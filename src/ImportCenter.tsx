import { useState, type ChangeEvent } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, LoaderCircle, Upload } from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import {
  commitLegacyImport,
  detectFieldMapping,
  legacyFields,
  parseLegacyFile,
  type FieldMapping,
  type ParsedImport,
} from './legacyImport';

type Props = {
  database: Firestore | null;
  configured: boolean;
};

function readableFirebaseError(issue: unknown): string {
  if (typeof issue === 'object' && issue !== null && 'code' in issue
    && (issue as { code?: unknown }).code === 'permission-denied') {
    return 'صلاحيات Firestore غير محدثة. انشر ملف firestore.rules من المشروع في Firebase Console قبل الاستيراد.';
  }
  return issue instanceof Error ? issue.message : 'فشل الاستيراد. راجع اتصال Firebase.';
}

export default function ImportCenter({ database, configured }: Props) {
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [mapping, setMapping] = useState<FieldMapping>({});
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ batchId: string; imported: number; duplicates: number } | null>(null);

  async function loadFile(file: File, sheetName?: string) {
    setLoadingFile(true);
    setError('');
    setResult(null);
    try {
      const contents = await parseLegacyFile(file, sheetName);
      setSelectedFile(file);
      setParsed(contents);
      setMapping(detectFieldMapping(contents.headers));
    } catch (issue) {
      setParsed(null);
      setSelectedFile(file);
      setError(issue instanceof Error ? issue.message : 'تعذر قراءة الملف.');
    } finally {
      setLoadingFile(false);
    }
  }

  async function onFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) await loadFile(file);
    event.target.value = '';
  }

  async function onSheetChange(event: ChangeEvent<HTMLSelectElement>) {
    if (selectedFile) await loadFile(selectedFile, event.target.value);
  }

  async function confirmImport() {
    if (!database || !parsed) return;
    setImporting(true);
    setError('');
    try {
      setResult(await commitLegacyImport(database, parsed, mapping));
    } catch (issue) {
      setError(readableFirebaseError(issue));
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">استيراد البيانات القديمة</p><h1>مركز الاستيراد</h1></div>
      </div>
      <section className="import-panel">
        <div className="import-intro">
          <div className="import-icon"><FileSpreadsheet size={22} /></div>
          <div>
            <h2>استيراد سجل Excel إلى Firestore</h2>
            <p>ارفع ملف Excel أو CSV الأصلي لتحويل الصفوف إلى سجلات مرتبطة، مع حفظ نسخة غير معدلة من كل صف مستورد.</p>
          </div>
        </div>
        {!configured && (
          <div className="import-notice warning">
            <AlertTriangle size={17} />
            <span>Firebase غير مُعد بعد. أضف مفاتيح مشروعك إلى <code>.env.local</code> ثم أعد تشغيل التطبيق.</span>
          </div>
        )}
        {configured && (
          <div className="import-notice success">
            <CheckCircle2 size={17} />
            <span>تم إعداد Firebase. سجّل الدخول بحساب مخوّل وتأكد من نشر قواعد Firestore قبل الحفظ.</span>
          </div>
        )}
        <label className="upload-zone">
          {loadingFile ? <LoaderCircle className="spin" size={24} /> : <Upload size={23} />}
          <strong>{selectedFile ? selectedFile.name : 'اختر ملف Excel أو CSV'}</strong>
          <span>الامتدادات المدعومة: .xlsx، .xls، .csv</span>
          <input type="file" accept=".xlsx,.xls,.csv" onChange={onFileSelected} />
        </label>

        {parsed && (
          <>
            <div className="import-meta">
              <span><strong>ورقة العمل:</strong>
                <select value={parsed.sheetName} onChange={onSheetChange}>
                  {parsed.sheetNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </span>
              <span><strong>صف العناوين:</strong> {parsed.headerRowNumber}</span>
              <span><strong>الصفوف:</strong> {parsed.rows.length}</span>
              <span><strong>الأعمدة:</strong> {parsed.headers.length}</span>
            </div>

            <div className="mapping-title"><h3>مطابقة أعمدة الملف</h3><span>راجع المطابقة قبل الاستيراد</span></div>
            <div className="mapping-grid">
              {legacyFields.map(({ field, label }) => (
                <label key={field}>
                  <span>{label}</span>
                  <select value={mapping[field] ?? ''} onChange={(event) =>
                    setMapping((current) => ({ ...current, [field]: event.target.value }))
                  }>
                    <option value="">غير موجود / اتركه فارغاً</option>
                    {parsed.headers.filter(Boolean).map((header) => <option key={header} value={header}>{header}</option>)}
                  </select>
                </label>
              ))}
            </div>

            <div className="import-notice warning">
              <AlertTriangle size={17} />
              <span>الخلايا المالية الفارغة ستظل غير محددة، وعدد المصاعد المفقود سيُعلّم للمراجعة. لن تُنشأ تواريخ أو معاملات مالية تاريخية.</span>
            </div>

            <div className="mapping-title"><h3>معاينة البيانات الأصلية</h3><span>المعاينة تشمل جميع الصفوف ويمكن تمرير الجدول أفقياً</span></div>
            <div className="table-scroll import-preview">
              <table>
                <thead><tr>{parsed.headers.map((header, index) => <th key={`${header}-${index}`}>{header || `عمود ${index + 1}`}</th>)}</tr></thead>
                <tbody>{parsed.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>{parsed.headers.map((header, columnIndex) => {
                    const value = row.cells[columnIndex];
                    const display = value === null || value === undefined ? '' : String(value);
                    return <td key={`${header}-${columnIndex}`}>{display}</td>;
                  })}</tr>
                ))}</tbody>
              </table>
            </div>
            <div className="import-submit">
              <span>سيتم تخزين الصف الأصلي واسم الملف ورقم الصف ووقت الاستيراد ومعرّف الدفعة.</span>
              <button className="primary-button" disabled={!database || importing || parsed.rows.length === 0} onClick={confirmImport}>
                {importing ? <LoaderCircle className="spin" size={16} /> : <Upload size={16} />}
                {importing ? 'جارٍ الحفظ...' : 'تأكيد الاستيراد إلى Firebase'}
              </button>
            </div>
          </>
        )}
        {error && <div className="import-notice error"><AlertTriangle size={17} /><span>{error}</span></div>}
        {result && (
          <div className="import-notice success">
            <CheckCircle2 size={17} />
            <span>اكتمل الاستيراد: {result.imported} صف جديد، {result.duplicates} صف مكرر تم تخطيه. رقم الدفعة: {result.batchId}</span>
          </div>
        )}
      </section>
    </>
  );
}
