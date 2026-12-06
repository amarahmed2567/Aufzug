import { useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query as firestoreQuery, where, type DocumentData, type Firestore } from 'firebase/firestore';
import {
  LayoutDashboard, Users, Building2, ContactRound, FileText, Wrench, CalendarDays,
  BadgeDollarSign, ShieldCheck, Download, Upload, Search, Bell, Settings,
  ChevronDown, Plus, ArrowUpRight, MoreHorizontal,
  MapPin, Phone, MessageCircle, ChevronLeft, AlertTriangle,
  Clock3, WalletCards, FolderKanban, Menu, X,
  Filter, Columns3, RefreshCw
} from 'lucide-react';
import { auth, db, firebaseConfigured } from './firebase';
import ImportCenter from './ImportCenter';
import BusinessManagement from './BusinessManagement';

type NavItem = { label: string; icon: typeof LayoutDashboard; badge?: string };

const navItems: NavItem[] = [
  { label: 'لوحة التحكم', icon: LayoutDashboard },
  { label: 'سجل العملاء والأعمال', icon: ContactRound },
  { label: 'العملاء', icon: Users },
  { label: 'العقارات والمصاعد', icon: Building2 },
  { label: 'العقود', icon: FileText },
  { label: 'المشاريع', icon: FolderKanban },
  { label: 'المهام وأوامر العمل', icon: Wrench },
  { label: 'الزيارات', icon: CalendarDays },
  { label: 'الضمان', icon: ShieldCheck },
  { label: 'خطط الدفع', icon: BadgeDollarSign },
  { label: 'المحفظة والذمم', icon: WalletCards },
  { label: 'مركز الاستيراد', icon: Upload },
];

const dashboardCollections = [
  'customers', 'properties', 'elevators', 'contracts', 'maintenanceRecords',
  'visits', 'breakdowns', 'projects', 'tasks', 'warranties',
  'paymentSchedules', 'payments', 'invoices', 'expenses', 'importedRows',
] as const;

type DashboardRecord = DocumentData & { id: string };
type DashboardData = Record<(typeof dashboardCollections)[number], DashboardRecord[]>;

const emptyDashboardData = (): DashboardData => ({
  customers: [],
  properties: [],
  elevators: [],
  contracts: [],
  maintenanceRecords: [],
  visits: [],
  breakdowns: [],
  projects: [],
  tasks: [],
  warranties: [],
  paymentSchedules: [],
  payments: [],
  invoices: [],
  expenses: [],
  importedRows: [],
});

function recordDate(record: DashboardRecord, ...keys: string[]): Date | null {
  for (const key of keys) {
    const value = record[key];
    if (value instanceof Date) return value;
    if (value && typeof value === 'object' && 'toDate' in value
      && typeof value.toDate === 'function') return value.toDate() as Date;
    if (typeof value === 'string' || typeof value === 'number') {
      const parsed = new Date(value);
      if (Number.isFinite(parsed.getTime())) return parsed;
    }
  }
  return null;
}

function recordAmount(record: DashboardRecord, ...keys: string[]): number {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return 0;
}

function isActive(record: DashboardRecord): boolean {
  return ['active', 'in_progress', 'scheduled', 'نشط', 'قيد التنفيذ', 'مجدول'].includes(
    String(record.status ?? record.lifecycleStatus ?? ''),
  );
}

function isCompleted(record: DashboardRecord): boolean {
  return ['completed', 'complete', 'done', 'مكتمل', 'منتهي'].includes(
    String(record.status ?? ''),
  );
}

type RegisterRow = {
  code: string;
  name: string;
  property: string;
  building: string;
  floors: string | number;
  elevators: string | number;
  type: string;
  price: string;
  tasks: string;
  visit: string;
  status: string;
  paid: string;
  outstanding: string;
  payment: string;
};

const rows: RegisterRow[] = [
  { code: 'C-1048', name: 'شركة الياقوت العقارية', property: 'برج الياسمين - حي النخيل', building: 'B-102', floors: 18, elevators: 4, type: 'صيانة وتجديد', price: '480,000 ج.م', tasks: 'تجديد المصعد رقم 2', visit: 'اليوم، 10:30', status: 'نشط', paid: '180,000', outstanding: '300,000', payment: 'دفعات شهرية' },
  { code: 'C-1032', name: 'مؤسسة رواسي للتجارة', property: 'مبنى رواسي التجاري', building: 'B-089', floors: 12, elevators: 3, type: 'توريد وتركيب', price: '720,000 ج.م', tasks: 'تسليم وثائق الضمان', visit: 'غداً، 09:00', status: 'قيد التنفيذ', paid: '360,000', outstanding: '360,000', payment: 'دفعتان' },
  { code: 'C-0991', name: 'مجموعة النخيل', property: 'مجمع النخيل التجاري', building: 'C-221', floors: 7, elevators: 6, type: 'صيانة', price: '96,000 ج.م', tasks: 'فحص دوري شامل', visit: '12 ديسمبر', status: 'نشط', paid: '96,000', outstanding: '0', payment: 'اشتراك شهري' },
  { code: 'C-0874', name: 'فندق الواحة الدولي', property: 'فندق الواحة - الفرع الرئيسي', building: 'H-041', floors: 14, elevators: 5, type: 'تجديد', price: '640,000 ج.م', tasks: 'اعتماد التصميم النهائي', visit: 'غير مجدولة', status: 'بانتظار الموافقة', paid: '128,000', outstanding: '512,000', payment: 'مراحل المشروع' },
];

const formatEgp = (amount: number) => new Intl.NumberFormat('ar-EG', {
  style: 'currency',
  currency: 'EGP',
  maximumFractionDigits: 2,
}).format(amount);

function App() {
  const [active, setActive] = useState('لوحة التحكم');
  const [period, setPeriod] = useState('هذا الشهر');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState<User | null>(auth?.currentUser ?? null);
  const [authLoading, setAuthLoading] = useState(Boolean(auth));
  const [dashboardData, setDashboardData] = useState<DashboardData>(emptyDashboardData);
  const [dashboardErrors, setDashboardErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const database = db;
    if (!database) {
      setDashboardData(emptyDashboardData());
      return;
    }

    const unsubscribers = dashboardCollections.map((name) =>
      onSnapshot(
        firestoreQuery(collection(database, name)),
        (snapshot) => {
          setDashboardData((current) => ({
            ...current,
            [name]: snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id })),
          }));
          setDashboardErrors((current) => {
            if (!(name in current)) return current;
            const next = { ...current };
            delete next[name];
            return next;
          });
        },
        (error) => {
          setDashboardData((current) => ({ ...current, [name]: [] }));
          setDashboardErrors((current) => ({ ...current, [name]: error.message }));
        },
      ),
    );
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }
    return onAuthStateChanged(auth, (authenticatedUser) => {
      setUser(authenticatedUser);
      setAuthLoading(false);
    });
  }, []);

  if (authLoading) return <div className="auth-loading">جارٍ التحقق من تسجيل الدخول...</div>;
  if (auth && !user) return <SignInPage />;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const periodStart = period === 'هذا العام'
    ? new Date(now.getFullYear(), 0, 1)
    : monthStart;
  const periodEnd = period === 'هذا العام'
    ? new Date(now.getFullYear() + 1, 0, 1)
    : nextMonth;
  const monthVisits = dashboardData.visits.filter((visit) => {
    const date = recordDate(visit, 'scheduledDate', 'actualVisitAt', 'visitDate', 'date');
    return date !== null && date >= monthStart && date < nextMonth;
  });
  const periodVisits = dashboardData.visits.filter((visit) => {
    const date = recordDate(visit, 'scheduledDate', 'actualVisitAt', 'visitDate', 'date');
    return date !== null && date >= periodStart && date < periodEnd;
  });
  const completedThisMonth = periodVisits.filter(isCompleted).length;
  const overdueVisits = dashboardData.visits.filter((visit) => {
    const date = recordDate(visit, 'scheduledDate', 'visitDate', 'date');
    return date !== null && date < now && !isCompleted(visit);
  }).length;
  const propertiesWithUnknownElevatorCount = dashboardData.properties.filter((property) =>
    typeof property.declaredElevatorCount !== 'number'
      && typeof property.elevatorCount !== 'number',
  ).length;
  const confirmedElevators = dashboardData.elevators.length > 0
    ? dashboardData.elevators.length
    : dashboardData.properties.reduce((total, property) =>
      total + (typeof property.declaredElevatorCount === 'number'
        ? property.declaredElevatorCount
        : typeof property.elevatorCount === 'number' ? property.elevatorCount : 0), 0);
  const operationalElevators = dashboardData.elevators.filter((elevator) =>
    ['operational', 'active', 'يعمل', 'تشغيلي'].includes(String(elevator.operationalStatus ?? elevator.status ?? '')),
  ).length;
  const outOfServiceElevators = dashboardData.elevators.filter((elevator) =>
    ['out_of_service', 'out of service', 'معطل', 'خارج الخدمة'].includes(String(elevator.operationalStatus ?? elevator.status ?? '')),
  ).length;
  const remainingMonthlyVisits = periodVisits.filter((visit) => !isCompleted(visit)).length;
  const activeContracts = dashboardData.contracts.filter((contract) =>
    isActive(contract)
      && ['maintenance', 'maintenance_modernization'].includes(String(contract.serviceType ?? '')),
  ).length;
  const operationsKpis = [
    { title: 'إجمالي العملاء', value: dashboardData.customers.length, change: 'مسجل في قاعدة البيانات', icon: Users, tone: 'blue' },
    { title: 'إجمالي العقارات', value: dashboardData.properties.length, change: `${propertiesWithUnknownElevatorCount} بحاجة لحصر المصاعد`, icon: Building2, tone: 'violet' },
    { title: 'المصاعد المؤكدة', value: confirmedElevators, change: 'من بيانات Firestore', icon: Building2, tone: 'cyan' },
    { title: 'مصاعد تعمل', value: operationalElevators, change: 'الحالة التشغيلية المسجلة', icon: Building2, tone: 'blue' },
    { title: 'مصاعد خارج الخدمة', value: outOfServiceElevators, change: 'الحالة التشغيلية المسجلة', icon: AlertTriangle, tone: 'orange' },
    { title: 'عقود الصيانة النشطة', value: activeContracts, change: 'الحالة النشطة فقط', icon: FileText, tone: 'blue' },
    { title: 'زيارات مكتملة في الفترة', value: completedThisMonth, change: 'زيارات مرتبطة ومسجلة', icon: CalendarDays, tone: 'cyan' },
    { title: 'زيارات صيانة متبقية', value: remainingMonthlyVisits, change: 'في الفترة المحددة وغير مكتملة', icon: CalendarDays, tone: 'violet' },
    { title: 'زيارات متأخرة', value: overdueVisits, change: 'حسب تاريخ الزيارة والحالة', icon: Clock3, tone: 'orange' },
    { title: 'أعطال مفتوحة', value: dashboardData.breakdowns.filter((breakdown) => !isCompleted(breakdown)).length, change: 'أعطال غير مكتملة', icon: Wrench, tone: 'orange' },
    { title: 'مهام متأخرة', value: dashboardData.tasks.filter((task) => {
      const due = recordDate(task, 'plannedExecutionDate', 'dueDate');
      return due !== null && due < now && !isCompleted(task);
    }).length, change: 'مهام غير مكتملة', icon: AlertTriangle, tone: 'violet' },
  ];
  const activeProjects = dashboardData.projects.filter(isActive).slice(0, 4);
  const monthlySchedules = dashboardData.paymentSchedules.filter((schedule) => {
    const due = recordDate(schedule, 'dueDate');
    return due !== null && due >= periodStart && due < periodEnd && !isCompleted(schedule);
  });
  const overdueSchedules = dashboardData.paymentSchedules.filter((schedule) => {
    const due = recordDate(schedule, 'dueDate');
    return due !== null && due < now && !isCompleted(schedule);
  });
  const paymentCollections = dashboardData.payments.filter((payment) => {
    const date = recordDate(payment, 'paymentDate', 'paidAt', 'createdAt');
    return date !== null && date >= periodStart && date < periodEnd
      && payment.isOpeningBalance !== true && payment.source !== 'legacy_import';
  });
  const monthlyCollected = paymentCollections.reduce((total, payment) =>
    total + recordAmount(payment, 'amountEgp', 'amount'), 0);
  const monthlyExpenses = dashboardData.expenses.filter((expense) => {
    const date = recordDate(expense, 'expenseDate', 'date', 'createdAt');
    return date !== null && date >= periodStart && date < periodEnd;
  }).reduce((total, expense) => total + recordAmount(expense, 'amountEgp', 'amount'), 0);
  const invoiceReceivables = dashboardData.invoices.reduce((total, invoice) =>
    total + Math.max(0, recordAmount(invoice, 'amountEgp', 'amount')
      - recordAmount(invoice, 'paidAmountEgp', 'paidAmount')), 0);
  const scheduleReceivables = dashboardData.paymentSchedules.reduce((total, schedule) =>
    total + Math.max(0, recordAmount(schedule, 'outstandingAmountEgp', 'outstandingAmount')), 0);
  const importedOpeningReceivables = dashboardData.importedRows
    .filter((record) => record.sourceType === 'customer_record')
    .reduce((total, record) => {
      const normalized = record.normalized as Record<string, unknown> | undefined;
      return total + (typeof normalized?.openingOutstandingAmount === 'number'
        ? normalized.openingOutstandingAmount : 0);
    }, 0);
  const totalReceivables = Math.max(
    0,
    importedOpeningReceivables + invoiceReceivables
      + (dashboardData.invoices.length === 0 ? scheduleReceivables : 0),
  );
  const monthlyInstallmentObligations = monthlySchedules.reduce((total, schedule) =>
    total + recordAmount(schedule, 'outstandingAmountEgp', 'outstandingAmount', 'expectedAmountEgp', 'expectedAmount'), 0);
  const paymentDueByEvent = (events: string[]) => dashboardData.paymentSchedules
    .filter((schedule) => events.includes(String(schedule.dueEvent ?? schedule.milestoneCondition ?? '')))
    .reduce((total, schedule) =>
      total + recordAmount(schedule, 'outstandingAmountEgp', 'outstandingAmount', 'expectedAmountEgp', 'expectedAmount'), 0);
  const chartDays = Array.from({ length: 12 }, (_, index) => {
    const day = index + 1;
    const visits = monthVisits.filter((visit) =>
      recordDate(visit, 'scheduledDate', 'actualVisitAt', 'visitDate', 'date')?.getDate() === day,
    );
    return { day, completed: visits.filter(isCompleted).length, planned: visits.filter((visit) => !isCompleted(visit)).length };
  });
  const chartMax = Math.max(1, ...chartDays.flatMap((day) => [day.completed, day.planned]));
  const contractTypes = [
    { label: 'صيانة', type: 'maintenance', tone: 'blue-dot' },
    { label: 'تجديد', type: 'modernization', tone: 'violet-dot' },
    { label: 'توريد وتركيب', type: 'supply_installation', tone: 'cyan-dot' },
    { label: 'أخرى', type: 'other', tone: 'orange-dot' },
  ].map((item) => ({
    ...item,
    count: dashboardData.contracts.filter((contract) => contract.serviceType === item.type).length,
  }));
  const contractsForDonut = contractTypes.reduce((total, item) => total + item.count, 0);
  const donutStops: string[] = [];
  let donutPosition = 0;
  const donutColors = ['#3971df', '#7564d9', '#43aaa0', '#e2a45c'];
  contractTypes.forEach((item, index) => {
    const end = donutPosition + (contractsForDonut === 0 ? 0 : item.count / contractsForDonut * 100);
    donutStops.push(`${donutColors[index]} ${donutPosition}% ${end}%`);
    donutPosition = end;
  });
  const donutBackground = contractsForDonut === 0
    ? '#e8edf4'
    : `conic-gradient(${donutStops.join(',')})`;

  return (
    <div className="app-shell" dir="rtl">
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><ArrowUpRight size={20} /></div>
          <div>
            <strong>Elevate Pro</strong>
            <span>إدارة أعمال المصاعد</span>
          </div>
        </div>
        <button className="close-sidebar" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        <nav>
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${active === label ? 'active' : ''}`} onClick={() => { setActive(label); setSidebarOpen(false); }}>
              <Icon size={18} />
              <span>{label}</span>
            {label === 'المشاريع' && dashboardData.projects.filter(isActive).length > 0
              && <b className="nav-badge">{dashboardData.projects.filter(isActive).length}</b>}
            {label === 'المهام وأوامر العمل' && dashboardData.tasks.filter((task) => !isCompleted(task)).length > 0
              && <b className="nav-badge">{dashboardData.tasks.filter((task) => !isCompleted(task)).length}</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button className="nav-item"><Settings size={18} /><span>الإعدادات</span></button>
          <div className="profile">
            <div className="avatar">A</div>
            <div><strong>admin</strong><span>مدير النظام</span></div>
            <MoreHorizontal size={17} />
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="menu-button" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumbs"><span>الرئيسية</span><ChevronLeft size={14}/><strong>{active}</strong></div>
          <div className="top-actions">
            <button className="icon-button"><Search size={19} /></button>
            <button className="icon-button notification"><Bell size={19} /><i /></button>
            <button className="primary-button" onClick={() => setActive('العملاء')}><Plus size={17} /> عميل جديد</button>
          </div>
        </header>

        <div className="content">
          {!firebaseConfigured && (
            <div className="connection-banner">
              <AlertTriangle size={17} />
              <span>وضع المعاينة: اربط إعدادات Firebase لعرض البيانات الحقيقية واستيراد ملف الشركة.</span>
            </div>
          )}
          {active === 'لوحة التحكم' && Object.keys(dashboardErrors).length > 0 && (
            <div className="import-notice error">
              <AlertTriangle size={17} />
              <span>تعذر تحميل بعض بيانات Firestore؛ عُرضت قيمها بصفر. راجع قواعد القراءة للمجموعات: {Object.keys(dashboardErrors).join('، ')}</span>
            </div>
          )}
          {active === 'لوحة التحكم' ? (
            <>
              <div className="page-heading">
                <div><p className="eyebrow">نظرة عامة</p><h1>لوحة التحكم</h1></div>
                <div className="filters">
                  <button className="filter-button" onClick={() => setPeriod(period === 'هذا الشهر' ? 'هذا العام' : 'هذا الشهر')}><CalendarDays size={16} /> {period} <ChevronDown size={15} /></button>
                  <button className="icon-button"><RefreshCw size={17} /></button>
                </div>
              </div>

              <section className="section-block">
                <div className="section-title"><h2>نظرة العمليات</h2><span className="live-source-label">مباشر من Firestore</span></div>
                <div className="kpi-grid">
                  {operationsKpis.map(({ title, value, change, icon: Icon, tone }) => (
                    <div className="kpi-card" key={title}>
                      <div className={`kpi-icon ${tone}`}><Icon size={21} /></div>
                      <div className="kpi-copy"><span>{title}</span><strong>{value.toLocaleString('ar-EG')}</strong><small>{change}</small></div>
                      <MoreHorizontal className="kpi-more" size={17}/>
                    </div>
                  ))}
                </div>
              </section>

              <div className="overview-grid">
                <section className="panel wide-panel">
                  <div className="panel-heading"><div><p>الزيارات الشهرية</p><h3>الصيانة والأعمال الميدانية</h3></div><span className="live-source-label">{now.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })}</span></div>
                  <div className="chart-wrap">
                    <div className="chart-labels"><span>{chartMax}</span><span>{Math.ceil(chartMax * .75)}</span><span>{Math.ceil(chartMax * .5)}</span><span>{Math.ceil(chartMax * .25)}</span><span>0</span></div>
                    <div className="bar-chart">
                      {chartDays.map(({ day, completed, planned }) => <div className="bar-column" key={day}><div className="bar completed" style={{height: `${completed / chartMax * 100}%`}}/><div className="bar planned" style={{height: `${planned / chartMax * 100}%`}}/><span>{day}</span></div>)}
                    </div>
                  </div>
                  <div className="chart-legend"><span><i className="dot completed-dot"/>مكتملة</span><span><i className="dot planned-dot"/>مجدولة</span></div>
                </section>

                <section className="panel side-panel">
                  <div className="panel-heading"><div><p>حالة العقود</p><h3>توزيع العقود</h3></div><button className="plain-icon"><MoreHorizontal size={18}/></button></div>
                  <div className="donut-wrap">
                    <div className="donut" style={{ background: donutBackground }}><div><strong>{contractsForDonut.toLocaleString('ar-EG')}</strong><span>عقد مسجل</span></div></div>
                  </div>
                  <div className="contract-list">
                    {contractTypes.map((item) => <div key={item.type}><span><i className={`dot ${item.tone}`}/>{item.label}</span><strong>{item.count.toLocaleString('ar-EG')}</strong></div>)}
                  </div>
                </section>
              </div>

              <section className="section-block">
                <div className="section-title"><h2>المشاريع النشطة</h2><span className="live-source-label">{dashboardData.projects.filter(isActive).length.toLocaleString('ar-EG')} مشروع</span></div>
                <div className="project-grid">
                  {activeProjects.length > 0 ? activeProjects.map((project) => {
                    const status = String(project.status ?? 'نشط');
                    const dueDate = recordDate(project, 'plannedCompletionDate', 'dueDate');
                    const projectTasks = dashboardData.tasks.filter((task) => task.projectId === project.id);
                    const completedTasks = projectTasks.filter(isCompleted).length;
                    const progress = projectTasks.length > 0
                      ? Math.round(completedTasks / projectTasks.length * 100)
                      : 0;
                    const tone = status.toLocaleLowerCase().includes('material') ? 'orange'
                      : status.toLocaleLowerCase().includes('approval') ? 'violet' : 'blue';
                    return (
                      <div className="project-card" key={project.id}>
                        <div className="project-top"><div className={`project-icon ${tone}`}><FolderKanban size={18}/></div><span className={`status-pill ${tone}`}>{status}</span></div>
                        <h3>{String(project.projectTitle ?? project.title ?? 'مشروع بدون عنوان')}</h3>
                        <p>{String(project.customerName ?? 'عميل غير محدد')}</p>
                        <div className="progress-meta"><span>تقدم المهام</span><strong>{progress.toLocaleString('ar-EG')}٪</strong></div>
                        <div className="progress"><i style={{width: `${progress}%`}} /></div>
                        <div className="project-footer"><span><Clock3 size={14}/> الاستحقاق</span><strong>{dueDate ? dueDate.toLocaleDateString('ar-EG') : 'غير محدد'}</strong></div>
                      </div>
                    );
                  }) : <div className="dashboard-empty">لا توجد مشاريع نشطة مسجلة — ٠</div>}
                </div>
              </section>

              <div className="bottom-grid">
                <section className="panel"><div className="panel-heading"><div><p>الضمان والعقود</p><h3>تنبيهات خلال 30 يوماً</h3></div></div>
                  {(() => {
                    const reminderLimit = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
                    const expiringWarranties = dashboardData.warranties.filter((warranty) => {
                      const expiry = recordDate(warranty, 'warrantyEndDate', 'endDate');
                      return expiry !== null && expiry >= now && expiry <= reminderLimit;
                    }).length;
                    const expiringContracts = dashboardData.contracts.filter((contract) => {
                      const expiry = recordDate(contract, 'endDate', 'expiryDate');
                      return expiry !== null && expiry >= now && expiry <= reminderLimit;
                    }).length;
                    return <div className="alert-list">
                      <div className="alert-item"><div className="alert-icon orange"><AlertTriangle size={17}/></div><div><strong>ضمانات على وشك الانتهاء</strong><span>حسب تاريخ نهاية الضمان</span></div><b>{expiringWarranties.toLocaleString('ar-EG')}</b></div>
                      <div className="alert-item"><div className="alert-icon red"><FileText size={17}/></div><div><strong>عقود تنتهي قريباً</strong><span>حسب تاريخ نهاية العقد</span></div><b>{expiringContracts.toLocaleString('ar-EG')}</b></div>
                    </div>;
                  })()}
                </section>
                <section className="panel"><div className="panel-heading"><div><p>النظرة المالية</p><h3>ملخص الفترة</h3></div></div>
                  <div className="finance-grid">
                    <div><span>تحصيلات الفترة</span><strong>{formatEgp(monthlyCollected)}</strong><small>من المدفوعات المسجلة</small></div>
                    <div><span>إجمالي المستحقات</span><strong>{formatEgp(totalReceivables)}</strong><small>يشمل الرصيد الافتتاحي</small></div>
                    <div><span>التزامات الأقساط</span><strong>{formatEgp(monthlyInstallmentObligations)}</strong><small className="negative">{formatEgp(overdueSchedules.reduce((total, item) => total + recordAmount(item, 'outstandingAmountEgp', 'outstandingAmount'), 0))} متأخرة</small></div>
                    <div><span>مستحق عند التسليم</span><strong>{formatEgp(paymentDueByEvent(['delivery', 'upon_delivery', 'التسليم']))}</strong><small>حسب شروط الدفع المسجلة</small></div>
                    <div><span>مستحق عند الإتمام</span><strong>{formatEgp(paymentDueByEvent(['completion', 'project_completion', 'upon_completion', 'الإتمام']))}</strong><small>حسب شروط الدفع المسجلة</small></div>
                    <div><span>مصروفات الفترة</span><strong>{formatEgp(monthlyExpenses)}</strong><small>صافي التدفق: {formatEgp(monthlyCollected - monthlyExpenses)}</small></div>
                    <div><span>ذمم افتتاحية مستوردة</span><strong>{formatEgp(importedOpeningReceivables)}</strong><small>لا تُحسب كتحصيل حالي</small></div>
                  </div>
                </section>
              </div>
            </>
          ) : active === 'سجل العملاء والأعمال' ? <RegisterTable database={db} /> :
            active === 'العملاء' ? <BusinessManagement database={db} page="customers" /> :
            active === 'المهام وأوامر العمل' ? <BusinessManagement database={db} page="maintenance" /> :
            active === 'مركز الاستيراد' ? <ImportCenter database={db} configured={firebaseConfigured} /> :
            <PlaceholderPage title={active} />}
        </div>
      </main>
    </div>
  );
}

function RegisterTable({ database }: { database: Firestore | null }) {
  const [query, setQuery] = useState('');
  const [records, setRecords] = useState<RegisterRow[]>(database ? [] : rows);
  const [loading, setLoading] = useState(Boolean(database));
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!database) {
      setRecords(rows);
      setLoading(false);
      return;
    }
    const recordsQuery = firestoreQuery(
      collection(database, 'importedRows'),
      where('sourceType', '==', 'customer_record'),
      limit(500),
    );
    return onSnapshot(recordsQuery, (snapshot) => {
      const liveRecords = snapshot.docs.map((document): RegisterRow => {
        const normalized = document.data().normalized as Record<string, unknown> | undefined;
        const value = (key: string) => normalized?.[key] === null || normalized?.[key] === undefined
          ? ''
          : String(normalized[key]);
        const money = (key: string) => {
          const amount = normalized?.[key];
          return typeof amount === 'number' ? amount.toLocaleString('ar-EG') : '—';
        };
        return {
          code: '—',
          name: value('customerName') || 'اسم غير محدد',
          property: value('propertyAddress') || 'عنوان غير محدد',
          building: value('buildingNumber') || '—',
          floors: value('floorCount') || '—',
          elevators: value('elevatorCount') || 'غير محدد',
          type: value('contractType') || 'بحاجة إلى تصنيف',
          price: typeof normalized?.legacyContractPrice === 'number' ? formatEgp(normalized.legacyContractPrice) : '—',
          tasks: value('legacyTasks') || '—',
          visit: value('legacyVisits') || '—',
          status: 'مستورد',
          paid: money('openingPaidAmount'),
          outstanding: money('openingOutstandingAmount'),
          payment: value('legacyPaymentTerms') || '—',
        };
      });
      liveRecords.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
      setRecords(liveRecords);
      setLoadError('');
      setLoading(false);
    }, (error) => {
      setLoadError(error.message);
      setLoading(false);
    });
  }, [database]);

  const filtered = records.filter(r => Object.values(r).join(' ').includes(query));
  return <>
    <div className="page-heading"><div><p className="eyebrow">البيانات الرئيسية</p><h1>سجل العملاء والأعمال</h1></div><div className="filters"><button className="filter-button"><Download size={16}/> تصدير Excel</button><button className="primary-button"><Plus size={17}/> إضافة عميل</button></div></div>
    <section className="table-panel">
      {database && <div className="data-source-note">بيانات مباشرة من Firestore · عرض أول 500 سجل مستورد</div>}
      {loadError && <div className="import-notice error"><AlertTriangle size={17}/><span>تعذر تحميل بيانات Firestore: {loadError}</span></div>}
      <div className="table-toolbar"><div className="search-box"><Search size={17}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="بحث بالعميل، العقار، رقم المبنى..." /></div><div className="table-tools"><button><Filter size={16}/> فلترة</button><button><Columns3 size={16}/> الأعمدة</button></div></div>
      <div className="table-scroll"><table><thead><tr><th>رمز العميل</th><th>اسم العميل</th><th>العقار / المبنى</th><th>الأدوار</th><th>المصاعد</th><th>نوع العقد</th><th>قيمة العقد</th><th>المهام الحالية</th><th>الزيارات المسجلة</th><th>الحالة</th><th>إجمالي المدفوع</th><th>الرصيد المستحق</th><th>شروط الدفع</th><th></th></tr></thead><tbody>{filtered.map((row, index) => <tr key={`${row.code}-${index}`}><td><strong className="customer-code">{row.code}</strong></td><td><strong>{row.name}</strong></td><td><div className="property-cell"><MapPin size={14}/><span>{row.property}<small>{row.building}</small></span></div></td><td>{row.floors}</td><td><span className="elevator-count">{row.elevators}</span></td><td>{row.type}</td><td><strong>{row.price}</strong></td><td>{row.tasks}</td><td>{row.visit}</td><td><span className={`table-status ${row.status === 'نشط' ? 'green' : 'orange'}`}>{row.status}</span></td><td>{row.paid === '—' ? '—' : row.paid === '0' ? formatEgp(0) : row.paid === '' ? '—' : `${row.paid} ج.م`}</td><td><strong className={row.outstanding === '0' ? 'paid' : 'due'}>{row.outstanding === '0' ? 'مسدد' : row.outstanding === '—' || row.outstanding === '' ? '—' : `${row.outstanding} ج.م`}</strong></td><td>{row.payment}</td><td><div className="row-actions"><button title="اتصال"><Phone size={15}/></button><button title="واتساب"><MessageCircle size={15}/></button><button><MoreHorizontal size={16}/></button></div></td></tr>)}</tbody></table></div>
      {loading && <div className="table-loading">جارٍ تحميل السجلات من Firestore...</div>}
      {!loading && filtered.length === 0 && <div className="table-loading">لا توجد سجلات مستوردة حتى الآن.</div>}
      <div className="pagination"><span>عرض {filtered.length} سجل</span></div>
    </section>
  </>;
}

function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) return;
    setBusy(true);
    setError('');
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'تعذر تسجيل الدخول.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page" dir="rtl">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand-mark"><ArrowUpRight size={20}/></div>
        <p className="eyebrow">Elevate Pro</p>
        <h1>تسجيل الدخول</h1>
        <p>استخدم حساب الموظف المضاف في Firebase Authentication.</p>
        <label>البريد الإلكتروني<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>كلمة المرور<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <div className="import-notice error"><AlertTriangle size={17}/><span>{error}</span></div>}
        <button className="primary-button" disabled={busy}>{busy ? 'جارٍ تسجيل الدخول...' : 'دخول'}</button>
      </form>
    </main>
  );
}

function PlaceholderPage({ title }: { title: string }) {
  return <><div className="page-heading"><div><p className="eyebrow">نظام Elevate Pro</p><h1>{title}</h1></div><button className="primary-button"><Plus size={17}/> إضافة جديد</button></div><section className="empty-state"><div className="empty-icon"><FolderKanban size={28}/></div><h2>{title}</h2><p>جاهز للربط ببيانات Firestore وعمليات الأعمال</p><button className="primary-button"><Plus size={17}/> إنشاء سجل</button></section></>;
}

export default App;
