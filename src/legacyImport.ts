import { arrayUnion, collection, doc, getDoc, writeBatch, type Firestore } from 'firebase/firestore';

export const legacyFields = [
  { field: 'legacyRowNumber', label: 'م', aliases: ['م', 'م.', 'رقم', 'row', 'no'] },
  { field: 'customerName', label: 'الاسم', aliases: ['الاسم', 'اسم العميل', 'customer name', 'name'] },
  { field: 'propertyAddress', label: 'العنوان', aliases: ['العنوان', 'عنوان العقار', 'property address', 'address'] },
  { field: 'buildingNumber', label: 'رقم المبنى', aliases: ['رقم المبنى', 'رقم المبني', 'building number'] },
  { field: 'googleMapsUrl', label: 'رابط العنوان', aliases: ['رابط العنوان', 'رابط الموقع', 'google maps', 'google maps url'] },
  { field: 'responsiblePersonPhone', label: 'رقم الطرف المسؤول', aliases: ['رقم الطرف المسؤول', 'رقم المسؤول', 'الهاتف', 'phone'] },
  { field: 'floorCount', label: 'عدد الأدوار', aliases: ['عدد الأدوار', 'عدد الادوار', 'الأدوار', 'floors'] },
  { field: 'elevatorCount', label: 'عدد المصاعد', aliases: ['عدد المصاعد', 'المصاعد', 'elevators'] },
  { field: 'contractType', label: 'نوع العقد', aliases: ['نوع العقد', 'نوع الخدمة', 'contract type'] },
  { field: 'legacyContractPrice', label: 'سعر العقد', aliases: ['سعر العقد', 'قيمة العقد', 'contract price'] },
  { field: 'legacyTasks', label: 'المهام', aliases: ['المهام', 'المهمة', 'tasks'] },
  { field: 'legacyVisits', label: 'الزيارات', aliases: ['الزيارات', 'زيارة', 'visits'] },
  { field: 'openingPaidAmount', label: 'المدفوع', aliases: ['المدفوع', 'إجمالي المدفوع', 'paid'] },
  { field: 'openingOutstandingAmount', label: 'المستحقات', aliases: ['المستحقات', 'المستحق', 'الرصيد', 'outstanding'] },
  { field: 'legacyPaymentTerms', label: 'نظام الدفع', aliases: ['نظام الدفع', 'طريقة الدفع', 'payment terms'] },
  { field: 'legacyNotes', label: 'ملاحظات', aliases: ['ملاحظات', 'ملاحظة', 'notes'] },
] as const;

export type ParsedImport = {
  fileName: string;
  sheetName: string;
  sheetNames: string[];
  headerRowNumber: number;
  headers: string[];
  rows: Array<{
    rowNumber: number;
    snapshot: Record<string, unknown>;
    cells: unknown[];
  }>;
};

export type FieldMapping = Record<string, string>;

export async function parseLegacyFile(file: File, sheetName?: string): Promise<ParsedImport> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const selectedSheet = sheetName ?? workbook.SheetNames[0];
  if (!selectedSheet || !workbook.Sheets[selectedSheet]) {
    throw new Error('لم يتم العثور على ورقة عمل صالحة في الملف.');
  }

  const worksheet = workbook.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    raw: true,
    blankrows: true,
  });
  const headerRowIndex = findHeaderRow(matrix);
  const headers = (matrix[headerRowIndex] ?? []).map((value) => String(value ?? '').trim());
  if (headers.every((header) => !header)) {
    throw new Error('الصف الأول لا يحتوي على عناوين أعمدة.');
  }

  const rows = matrix.slice(headerRowIndex + 1).map((cells, rowIndex) => {
    const snapshot: Record<string, unknown> = {};
    headers.forEach((header, columnIndex) => {
      const cellAddress = XLSX.utils.encode_cell({ r: headerRowIndex + rowIndex + 1, c: columnIndex });
      const cell = worksheet[cellAddress] as { l?: { Target?: string } } | undefined;
      const value = cells[columnIndex] ?? '';
      const snapshotKey = header || `_column_${columnIndex + 1}`;
      const originalCell = cell as (typeof cell & { v?: unknown; w?: string; t?: string; z?: string; f?: string }) | undefined;
      snapshot[snapshotKey] = {
        value: originalCell?.v ?? value,
        display: originalCell?.w ?? String(value),
        type: originalCell?.t ?? null,
        numberFormat: originalCell?.z ?? null,
        formula: originalCell?.f ?? null,
        hyperlink: originalCell?.l?.Target ?? null,
      };
    });
    return {
      rowNumber: headerRowIndex + rowIndex + 2,
      snapshot,
      cells: cells.map((value) => value ?? ''),
    };
  }).filter((row) => row.cells.some((value) => value !== ''));

  return {
    fileName: file.name,
    sheetName: selectedSheet,
    sheetNames: workbook.SheetNames,
    headerRowNumber: headerRowIndex + 1,
    headers,
    rows,
  };
}

function findHeaderRow(matrix: unknown[][]): number {
  const candidates = matrix.slice(0, 15);
  let bestIndex = 0;
  let bestScore = 0;
  candidates.forEach((cells, index) => {
    const headers = cells.map((value) => String(value ?? '').trim()).filter(Boolean);
    const recognized = Object.values(detectFieldMapping(headers)).length;
    const score = recognized * 100 + Math.min(headers.length, 20);
    if (recognized > 0 && score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  });
  if (bestScore > 0) return bestIndex;
  const counts = candidates.map((cells) =>
    cells.filter((value) => String(value ?? '').trim()).length,
  );
  const firstNonEmpty = counts.findIndex((count) => count > 0);
  if (firstNonEmpty < 0) return 0;
  const largestCount = Math.max(...counts);
  const largestIndex = counts.findIndex((count) => count === largestCount);
  return largestCount >= 3 && largestIndex > firstNonEmpty ? largestIndex : firstNonEmpty;
}

export function detectFieldMapping(headers: string[]): FieldMapping {
  const mapping: FieldMapping = {};
  for (const definition of legacyFields) {
    const header = headers.find((candidate) =>
      definition.aliases.some((alias) => normalizeHeader(candidate) === normalizeHeader(alias))
      || (definition.field === 'responsiblePersonPhone'
        && normalizeHeader(candidate).includes('رقمالطرفالمس'))
      || (definition.field === 'customerName'
        && normalizeHeader(candidate).startsWith('الاسم')),
    );
    if (header) mapping[definition.field] = header;
  }
  return mapping;
}

function normalizeHeader(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[\sـ._-]/g, '');
}

function parseNumber(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const normalized = String(value)
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٬,]/g, '')
    .replace(/[٫]/g, '.')
    .replace(/[^\d.eE+-]/g, '')
    .trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function mappedValue(row: Record<string, unknown>, mapping: FieldMapping, field: string): unknown {
  const sourceHeader = mapping[field];
  if (!sourceHeader) return '';
  const cell = row[sourceHeader];
  if (typeof cell === 'object' && cell !== null) {
    const originalCell = cell as { display?: unknown; hyperlink?: unknown };
    if (field === 'googleMapsUrl' && typeof originalCell.hyperlink === 'string') {
      return originalCell.hyperlink;
    }
    if ('display' in originalCell) return originalCell.display ?? '';
  }
  return cell ?? '';
}

function mappedText(row: Record<string, unknown>, mapping: FieldMapping, field: string): string {
  const value = mappedValue(row, mapping, field);
  return String(value ?? '').trim();
}

async function fingerprint(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function commitLegacyImport(
  db: Firestore,
  parsed: ParsedImport,
  mapping: FieldMapping,
): Promise<{ batchId: string; imported: number; duplicates: number }> {
  const batchRef = doc(collection(db, 'importBatches'));
  const createdAt = new Date().toISOString();
  const fingerprints = await Promise.all(parsed.rows.map((row) => fingerprint(JSON.stringify(row.snapshot))));
  const customerSheet = Boolean(mapping.customerName && mapping.propertyAddress && mapping.contractType);
  const seen = new Set<string>();
  const duplicateFlags = await Promise.all(fingerprints.map(async (value) => {
    const isInFileDuplicate = seen.has(value);
    seen.add(value);
    return isInFileDuplicate || (await getDoc(doc(db, 'importFingerprints', value))).exists();
  }));
  const newIndexes = duplicateFlags.flatMap((isDuplicate, index) => isDuplicate ? [] : [index]);

  await writeBatch(db).set(batchRef, {
    sourceFileName: parsed.fileName,
    worksheet: parsed.sheetName,
    importedAt: createdAt,
    status: 'importing',
    totalRows: parsed.rows.length,
    importedRows: 0,
    duplicateRows: duplicateFlags.filter(Boolean).length,
  }).commit();

  let imported = 0;
  try {
    for (let offset = 0; offset < newIndexes.length; offset += 90) {
      const indexes = newIndexes.slice(offset, offset + 90);
      const batch = writeBatch(db);
      for (const index of indexes) {
        const row = parsed.rows[index];
        const rowNumber = row.rowNumber;
        const rowRef = doc(collection(db, 'importedRows'));
        const fingerprintRef = doc(db, 'importFingerprints', fingerprints[index]);
        const customerName = customerSheet ? mappedText(row.snapshot, mapping, 'customerName') : '';
        const propertyAddress = mappedText(row.snapshot, mapping, 'propertyAddress');
        const customerId = customerName
          ? await fingerprint(customerName.trim().toLocaleLowerCase())
          : `unresolved-${batchRef.id}-${rowNumber}`;
        const buildingNumber = mappedText(row.snapshot, mapping, 'buildingNumber');
        const propertyId = propertyAddress || buildingNumber
          ? await fingerprint(`${customerId}:${propertyAddress.trim().toLocaleLowerCase()}:${buildingNumber}`)
          : `unresolved-${batchRef.id}-${rowNumber}`;
        const customerRef = doc(db, 'customers', customerId);
        const propertyRef = doc(db, 'properties', propertyId);
        const contractRef = doc(collection(db, 'contracts'));

        const normalized = {
          customerId,
          propertyId,
          contractId: contractRef.id,
          currency: 'EGP',
          legacyRowNumber: parseNumber(mappedValue(row.snapshot, mapping, 'legacyRowNumber')) ?? rowNumber,
          customerName,
          propertyAddress,
          buildingNumber: mappedText(row.snapshot, mapping, 'buildingNumber'),
          googleMapsUrl: mappedText(row.snapshot, mapping, 'googleMapsUrl'),
          responsiblePersonPhone: mappedText(row.snapshot, mapping, 'responsiblePersonPhone'),
          floorCount: parseNumber(mappedValue(row.snapshot, mapping, 'floorCount')),
          elevatorCount: parseNumber(mappedValue(row.snapshot, mapping, 'elevatorCount')),
          contractType: mappedText(row.snapshot, mapping, 'contractType'),
          legacyContractPrice: parseNumber(mappedValue(row.snapshot, mapping, 'legacyContractPrice')),
          legacyTasks: mappedText(row.snapshot, mapping, 'legacyTasks'),
          legacyVisits: mappedText(row.snapshot, mapping, 'legacyVisits'),
          openingPaidAmount: parseNumber(mappedValue(row.snapshot, mapping, 'openingPaidAmount')),
          openingOutstandingAmount: parseNumber(mappedValue(row.snapshot, mapping, 'openingOutstandingAmount')),
          legacyPaymentTerms: mappedText(row.snapshot, mapping, 'legacyPaymentTerms'),
          legacyNotes: mappedText(row.snapshot, mapping, 'legacyNotes'),
        };

        const customerRecord = Boolean(customerName);
        if (customerRecord) {
          batch.set(customerRef, {
            customerId,
            customerName,
            propertyId,
            propertyIds: arrayUnion(propertyId),
            phone: normalized.responsiblePersonPhone,
            status: 'active',
            propertyAddress,
            buildingNumber: normalized.buildingNumber,
            floorCount: normalized.floorCount,
            elevatorCount: normalized.elevatorCount,
            googleMapsUrl: normalized.googleMapsUrl,
            notes: normalized.legacyNotes,
            currency: 'EGP',
            importBatchId: batchRef.id,
            updatedAt: createdAt,
          }, { merge: true });
          batch.set(propertyRef, {
            propertyId,
            customerId,
            buildingNumber: normalized.buildingNumber,
            streetAddress: propertyAddress,
            googleMapsUrl: normalized.googleMapsUrl,
            responsiblePersonPhone: normalized.responsiblePersonPhone,
            floorCount: normalized.floorCount,
            declaredElevatorCount: normalized.elevatorCount,
            elevatorCountNeedsReview: normalized.elevatorCount === null,
            importBatchId: batchRef.id,
            updatedAt: createdAt,
          }, { merge: true });
          batch.set(contractRef, {
            customerId,
            propertyId,
            originalContractCategory: normalized.contractType,
            originalContractPrice: normalized.legacyContractPrice,
            currency: 'EGP',
            originalPaymentTerms: normalized.legacyPaymentTerms,
            serviceType: null,
            lifecycleStatus: null,
            requiresClassificationReview: true,
            importBatchId: batchRef.id,
            createdAt,
          });
        }
        batch.set(rowRef, {
          importBatchId: batchRef.id,
          originalRowNumber: rowNumber,
          sourceFileName: parsed.fileName,
          sourceWorksheet: parsed.sheetName,
          importedAt: createdAt,
          sourceType: customerRecord ? 'customer_record' : 'raw_archive',
          originalRowSnapshot: {
            headers: parsed.headers,
            cells: row.cells,
            valuesByHeader: row.snapshot,
          },
          normalized,
          financialReconciliationStatus: 'review_required',
        });
        batch.set(fingerprintRef, { importBatchId: batchRef.id, importedAt: createdAt });
      }
      await batch.commit();
      imported += indexes.length;
    }

    await writeBatch(db).update(batchRef, {
      status: 'completed',
      importedRows: imported,
      completedAt: new Date().toISOString(),
    }).commit();
    return { batchId: batchRef.id, imported, duplicates: duplicateFlags.filter(Boolean).length };
  } catch (error) {
    await writeBatch(db).update(batchRef, {
      status: 'partial_failure',
      importedRows: imported,
      error: error instanceof Error ? error.message : 'Unknown import error',
      updatedAt: new Date().toISOString(),
    }).commit();
    throw error;
  }
}
