import { useEffect, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { AlertTriangle, Check, Edit3, LoaderCircle, Plus, Search, X } from 'lucide-react';

type Customer = {
  id: string;
  customerName: string;
  phone: string;
  status: 'active' | 'inactive';
  propertyId: string;
  propertyAddress: string;
  buildingNumber: string;
  floorCount: number | null;
  elevatorCount: number | null;
  googleMapsUrl: string;
  notes: string;
};

type MaintenanceRecord = {
  id: string;
  customerId: string;
  customerName: string;
  title: string;
  description: string;
  scheduledDate: string;
  technician: string;
  status: 'active' | 'completed' | 'on_hold';
  amountEgp: number | null;
  notes: string;
};

type Props = {
  database: Firestore | null;
  page: 'customers' | 'maintenance';
};

function readableFirebaseError(issue: unknown): string {
  if (typeof issue === 'object' && issue !== null && 'code' in issue
    && (issue as { code?: unknown }).code === 'permission-denied') {
    return 'صلاحيات Firestore غير محدثة. انشر ملف firestore.rules من المشروع في Firebase Console لتفعيل الإضافة والتعديل.';
  }
  return issue instanceof Error ? issue.message : 'حدث خطأ أثناء الاتصال بـ Firebase.';
}

const egp = new Intl.NumberFormat('ar-EG', {
  style: 'currency',
  currency: 'EGP',
  maximumFractionDigits: 2,
});

function nullableNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export default function BusinessManagement({ database, page }: Props) {
  const isCustomers = page === 'customers';
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [queryText, setQueryText] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editingMaintenance, setEditingMaintenance] = useState<MaintenanceRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    if (!database) {
      setLoading(false);
      setError('اتصال Firebase غير متاح. راجع إعدادات المشروع.');
      return;
    }

    const unsubscribeCustomers = onSnapshot(
      query(collection(database, 'customers'), limit(500)),
      (snapshot) => {
        setCustomers(snapshot.docs.map((entry) => ({
          id: entry.id,
          customerName: String(entry.data().customerName ?? ''),
          phone: String(entry.data().phone ?? ''),
          status: entry.data().status === 'inactive' ? 'inactive' : 'active',
          propertyId: String(entry.data().propertyId ?? ''),
          propertyAddress: String(entry.data().propertyAddress ?? ''),
          buildingNumber: String(entry.data().buildingNumber ?? ''),
          floorCount: typeof entry.data().floorCount === 'number' ? entry.data().floorCount : null,
          elevatorCount: typeof entry.data().elevatorCount === 'number' ? entry.data().elevatorCount : null,
          googleMapsUrl: String(entry.data().googleMapsUrl ?? ''),
          notes: String(entry.data().notes ?? ''),
        })));
        setLoading(false);
        setError('');
      },
      (issue) => {
        setLoading(false);
        setError(readableFirebaseError(issue));
      },
    );
    const unsubscribeMaintenance = onSnapshot(
      query(collection(database, 'maintenanceRecords'), limit(500)),
      (snapshot) => setMaintenance(snapshot.docs.map((entry) => ({
        id: entry.id,
        customerId: String(entry.data().customerId ?? ''),
        customerName: String(entry.data().customerName ?? ''),
        title: String(entry.data().title ?? ''),
        description: String(entry.data().description ?? ''),
        scheduledDate: String(entry.data().scheduledDate ?? ''),
        technician: String(entry.data().technician ?? ''),
        status: entry.data().status === 'completed' || entry.data().status === 'on_hold'
          ? entry.data().status
          : 'active',
        amountEgp: typeof entry.data().amountEgp === 'number' ? entry.data().amountEgp : null,
        notes: String(entry.data().notes ?? ''),
      }))),
      (issue) => {
        setLoading(false);
        setError(readableFirebaseError(issue));
      },
    );
    return () => {
      unsubscribeCustomers();
      unsubscribeMaintenance();
    };
  }, [database]);

  const filteredCustomers = customers.filter((customer) =>
    [customer.customerName, customer.phone, customer.propertyAddress, customer.buildingNumber]
      .join(' ')
      .toLocaleLowerCase()
      .includes(queryText.toLocaleLowerCase()),
  );
  const filteredMaintenance = maintenance.filter((record) =>
    [record.customerName, record.title, record.description, record.technician, record.status]
      .join(' ')
      .toLocaleLowerCase()
      .includes(queryText.toLocaleLowerCase()),
  );

  function openNewForm() {
    setEditingCustomer(null);
    setEditingMaintenance(null);
    setFormOpen(true);
  }

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!database) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get('customerName') ?? '').trim();
    if (!name) return;
    const customer = {
      customerName: name,
      phone: String(form.get('phone') ?? '').trim(),
      status: String(form.get('status') ?? 'active') === 'inactive' ? 'inactive' : 'active',
      propertyAddress: String(form.get('propertyAddress') ?? '').trim(),
      buildingNumber: String(form.get('buildingNumber') ?? '').trim(),
      floorCount: nullableNumber(String(form.get('floorCount') ?? '')),
      elevatorCount: nullableNumber(String(form.get('elevatorCount') ?? '')),
      googleMapsUrl: String(form.get('googleMapsUrl') ?? '').trim(),
      notes: String(form.get('notes') ?? '').trim(),
      currency: 'EGP',
      updatedAt: serverTimestamp(),
    };

    try {
      setError('');
      if (editingCustomer) {
        const batch = writeBatch(database);
        batch.update(doc(database, 'customers', editingCustomer.id), customer);
        if (editingCustomer.propertyId) {
          batch.update(doc(database, 'properties', editingCustomer.propertyId), {
            customerName: name,
            streetAddress: customer.propertyAddress,
            buildingNumber: customer.buildingNumber,
            floorCount: customer.floorCount,
            declaredElevatorCount: customer.elevatorCount,
            googleMapsUrl: customer.googleMapsUrl,
            notes: customer.notes,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } else {
        const customerRef = doc(collection(database, 'customers'));
        const propertyRef = doc(collection(database, 'properties'));
        const batch = writeBatch(database);
        batch.set(customerRef, {
          ...customer,
          customerId: customerRef.id,
          propertyId: propertyRef.id,
          createdAt: serverTimestamp(),
        });
        batch.set(propertyRef, {
          propertyId: propertyRef.id,
          customerId: customerRef.id,
          customerName: name,
          streetAddress: customer.propertyAddress,
          buildingNumber: customer.buildingNumber,
          floorCount: customer.floorCount,
          declaredElevatorCount: customer.elevatorCount,
          elevatorCountNeedsReview: customer.elevatorCount === null,
          googleMapsUrl: customer.googleMapsUrl,
          notes: customer.notes,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      }
      setFormOpen(false);
      setEditingCustomer(null);
    } catch (issue) {
      setError(readableFirebaseError(issue));
    }
  }

  async function saveMaintenance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!database) return;
    const form = new FormData(event.currentTarget);
    const customerId = String(form.get('customerId') ?? '');
    const customer = customers.find((entry) => entry.id === customerId);
    if (!customerId || !customer) {
      setError('اختر عميلاً من قائمة العملاء أولاً.');
      return;
    }
    const record = {
      customerId,
      customerName: customer.customerName,
      propertyId: customer.propertyId,
      title: String(form.get('title') ?? '').trim(),
      description: String(form.get('description') ?? '').trim(),
      scheduledDate: String(form.get('scheduledDate') ?? ''),
      technician: String(form.get('technician') ?? '').trim(),
      status: String(form.get('status') ?? 'active') as MaintenanceRecord['status'],
      amountEgp: nullableNumber(String(form.get('amountEgp') ?? '')),
      currency: 'EGP',
      notes: String(form.get('notes') ?? '').trim(),
      updatedAt: serverTimestamp(),
    };
    try {
      setError('');
      if (editingMaintenance) {
        await updateDoc(doc(database, 'maintenanceRecords', editingMaintenance.id), record);
      } else {
        await addDoc(collection(database, 'maintenanceRecords'), {
          ...record,
          createdAt: serverTimestamp(),
        });
      }
      setFormOpen(false);
      setEditingMaintenance(null);
    } catch (issue) {
      setError(readableFirebaseError(issue));
    }
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">{isCustomers ? 'بيانات العملاء والعقارات' : 'الصيانة وأوامر العمل'}</p><h1>{isCustomers ? 'العملاء' : 'إدارة الصيانة'}</h1></div>
        <button className="primary-button" onClick={openNewForm}><Plus size={17} />{isCustomers ? 'إضافة عميل' : 'إضافة سجل صيانة'}</button>
      </div>
      {error && <div className="import-notice error"><AlertTriangle size={17}/><span>{error}</span></div>}
      <section className="table-panel">
        <div className="data-source-note">بيانات مباشرة من Firebase Firestore · العملة: الجنيه المصري (ج.م)</div>
        <div className="table-toolbar">
          <div className="search-box"><Search size={17}/><input value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder={isCustomers ? 'ابحث عن اسم العميل أو العقار أو الهاتف' : 'ابحث في سجلات الصيانة'} /></div>
        </div>
        <div className="table-scroll">
          {isCustomers ? (
            <table><thead><tr><th>اسم العميل</th><th>الهاتف</th><th>العنوان</th><th>رقم المبنى</th><th>الأدوار</th><th>المصاعد</th><th>الحالة</th><th>ملاحظات</th><th>إجراءات</th></tr></thead>
              <tbody>{filteredCustomers.map((customer) => (
                <tr key={customer.id}><td><strong>{customer.customerName}</strong></td><td dir="ltr">{customer.phone || '—'}</td>
                  <td>{customer.googleMapsUrl ? <a href={customer.googleMapsUrl} target="_blank" rel="noreferrer">{customer.propertyAddress || 'فتح الموقع'}</a> : customer.propertyAddress || '—'}</td>
                  <td>{customer.buildingNumber || '—'}</td><td>{customer.floorCount ?? '—'}</td><td>{customer.elevatorCount ?? 'غير محدد'}</td>
                  <td><span className={`table-status ${customer.status === 'active' ? 'green' : 'orange'}`}>{customer.status === 'active' ? 'نشط' : 'غير نشط'}</span></td>
                  <td>{customer.notes || '—'}</td>
                  <td><button className="row-edit" onClick={() => { setEditingCustomer(customer); setEditingMaintenance(null); setFormOpen(true); }}><Edit3 size={15}/> تعديل</button></td>
                </tr>
              ))}</tbody>
            </table>
          ) : (
            <table><thead><tr><th>العميل</th><th>المهمة / الصيانة</th><th>التفاصيل</th><th>تاريخ التنفيذ</th><th>الفني</th><th>المبلغ</th><th>الحالة</th><th>إجراءات</th></tr></thead>
              <tbody>{filteredMaintenance.map((record) => (
                <tr key={record.id}><td><strong>{record.customerName}</strong></td><td>{record.title}</td><td>{record.description || '—'}</td>
                  <td>{record.scheduledDate || 'غير محدد'}</td><td>{record.technician || '—'}</td>
                  <td>{record.amountEgp === null ? '—' : egp.format(record.amountEgp)}</td>
                  <td><span className={`table-status ${record.status === 'active' ? 'green' : 'orange'}`}>{record.status === 'active' ? 'نشط' : record.status === 'completed' ? 'مكتمل' : 'معلق'}</span></td>
                  <td><button className="row-edit" onClick={() => { setEditingMaintenance(record); setEditingCustomer(null); setFormOpen(true); }}><Edit3 size={15}/> تعديل</button></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
        {loading && <div className="table-loading"><LoaderCircle className="spin" size={16}/> جارٍ تحميل البيانات...</div>}
        {!loading && isCustomers && filteredCustomers.length === 0 && <div className="table-loading">لا يوجد عملاء بعد. ابدأ بإضافة أول عميل.</div>}
        {!loading && !isCustomers && filteredMaintenance.length === 0 && <div className="table-loading">لا توجد سجلات صيانة بعد. أضف سجلاً جديداً.</div>}
      </section>

      {formOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setFormOpen(false); }}>
          <section className="edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title">
            <div className="modal-heading"><h2 id="edit-title">{isCustomers ? editingCustomer ? 'تعديل بيانات العميل' : 'إضافة عميل جديد' : editingMaintenance ? 'تعديل سجل الصيانة' : 'إضافة سجل صيانة'}</h2><button className="icon-button" onClick={() => setFormOpen(false)}><X size={17}/></button></div>
            <form onSubmit={isCustomers ? saveCustomer : saveMaintenance}>
              {isCustomers ? (
                <>
                  <div className="form-grid">
                    <label>اسم العميل *<input name="customerName" required defaultValue={editingCustomer?.customerName ?? ''}/></label>
                    <label>رقم الهاتف<input name="phone" inputMode="tel" defaultValue={editingCustomer?.phone ?? ''}/></label>
                    <label className="form-wide">عنوان العقار<input name="propertyAddress" defaultValue={editingCustomer?.propertyAddress ?? ''}/></label>
                    <label>رقم المبنى<input name="buildingNumber" defaultValue={editingCustomer?.buildingNumber ?? ''}/></label>
                    <label>رابط Google Maps<input name="googleMapsUrl" type="url" dir="ltr" defaultValue={editingCustomer?.googleMapsUrl ?? ''}/></label>
                    <label>عدد الأدوار<input name="floorCount" type="number" min="0" defaultValue={editingCustomer?.floorCount ?? ''}/></label>
                    <label>عدد المصاعد<input name="elevatorCount" type="number" min="0" defaultValue={editingCustomer?.elevatorCount ?? ''}/></label>
                    <label>حالة العميل<select name="status" defaultValue={editingCustomer?.status ?? 'active'}><option value="active">نشط</option><option value="inactive">غير نشط</option></select></label>
                    <label className="form-wide">ملاحظات<textarea name="notes" rows={3} defaultValue={editingCustomer?.notes ?? ''}/></label>
                  </div>
                </>
              ) : (
                <div className="form-grid">
                  <label className="form-wide">العميل *<select name="customerId" required defaultValue={editingMaintenance?.customerId ?? ''}><option value="">اختر العميل</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.customerName} — {customer.propertyAddress}</option>)}</select></label>
                  <label>عنوان الصيانة *<input name="title" required defaultValue={editingMaintenance?.title ?? ''}/></label>
                  <label>الفني المسؤول<input name="technician" defaultValue={editingMaintenance?.technician ?? ''}/></label>
                  <label>تاريخ التنفيذ<input name="scheduledDate" type="date" defaultValue={editingMaintenance?.scheduledDate ?? ''}/></label>
                  <label>المبلغ (ج.م)<input name="amountEgp" type="number" min="0" step="0.01" defaultValue={editingMaintenance?.amountEgp ?? ''}/></label>
                  <label>الحالة<select name="status" defaultValue={editingMaintenance?.status ?? 'active'}><option value="active">نشط</option><option value="completed">مكتمل</option><option value="on_hold">معلق</option></select></label>
                  <label className="form-wide">تفاصيل العمل<textarea name="description" rows={3} defaultValue={editingMaintenance?.description ?? ''}/></label>
                  <label className="form-wide">ملاحظات<textarea name="notes" rows={2} defaultValue={editingMaintenance?.notes ?? ''}/></label>
                </div>
              )}
              {error && <div className="import-notice error"><AlertTriangle size={16}/><span>{error}</span></div>}
              <div className="modal-actions"><button type="button" className="filter-button" onClick={() => setFormOpen(false)}>إلغاء</button><button type="submit" className="primary-button"><Check size={16}/>حفظ في Firebase</button></div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
