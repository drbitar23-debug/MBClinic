import React, {useMemo, useState} from 'react';
import {
  Search,
  UserPlus,
  Pencil,
  Trash2,
  Phone,
  Stethoscope,
  Users,
} from 'lucide-react';
import {formatDateAr, Patient} from '../types/clinic';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

interface PatientsViewProps {
  patients: Patient[];
  loading: boolean;
  onSavePatient: (
    data: Omit<Patient, 'id' | 'clinic_id' | 'created_at'>,
    editingId?: string
  ) => Promise<void>;
  onDeletePatient: (id: string) => Promise<void>;
  onOpenChart: (patientId: string) => void;
  onOpenProfile: (patientId: string) => void;
  externalModalOpen?: boolean;
  onCloseExternalModal?: () => void;
}

export const PatientsView: React.FC<PatientsViewProps> = ({
  patients,
  loading,
  onSavePatient,
  onDeletePatient,
  onOpenChart,
  onOpenProfile,
  externalModalOpen = false,
  onCloseExternalModal,
}) => {
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<'all' | 'male' | 'female'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [birthDate, setBirthDate] = useState('');
  const [medicalHistory, setMedicalHistory] = useState('');
  const [notes, setNotes] = useState('');

  const isDialogOpen = modalOpen || externalModalOpen;

  const openCreateModal = () => {
    setEditingPatient(null);
    setFullName('');
    setPhone('');
    setGender('male');
    setBirthDate('');
    setMedicalHistory('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (patient: Patient) => {
    setEditingPatient(patient);
    setFullName(patient.full_name || '');
    setPhone(patient.phone || '');
    setGender(patient.gender === 'female' ? 'female' : 'male');
    setBirthDate(patient.birth_date || '');
    setMedicalHistory(patient.medical_history || '');
    setNotes(patient.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingPatient(null);
    setFormError(null);
    onCloseExternalModal?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setFormError('يرجى إدخال اسم المريض بالكامل.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSavePatient(
        {
          full_name: fullName.trim(),
          phone: phone.trim() || null,
          gender,
          birth_date: birthDate || null,
          medical_history: medicalHistory.trim() || null,
          notes: notes.trim() || null,
        },
        editingPatient?.id
      );
      closeModal();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر حفظ بيانات المريض.'
      );
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      const matchesGender = genderFilter === 'all' || p.gender === genderFilter;
      const matchesQuery =
        !q ||
        p.full_name.toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        (p.medical_history || '').toLowerCase().includes(q);
      return matchesGender && matchesQuery;
    });
  }, [patients, search, genderFilter]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم أو رقم الهاتف..."
              className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
            {(
              [
                {key: 'all', label: 'الكل'},
                {key: 'male', label: 'ذكور'},
                {key: 'female', label: 'إناث'},
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setGenderFilter(tab.key)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  genderFilter === tab.key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>إضافة مريض</span>
        </button>
      </div>

      {/* Patient List */}
      {loading ? (
        <TableSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title={search ? 'لا توجد نتائج مطابقة للبحث' : 'لا يوجد مرضى مسجلون بعد'}
          description={
            search
              ? 'جرب البحث باسم آخر أو رقم هاتف مختلف.'
              : 'ابدأ بإضافة أول مريض لتتمكن من جدولة المواعيد وحفظ مخطط الأسنان والفواتير.'
          }
          actionLabel={!search ? 'إضافة أول مريض' : undefined}
          onAction={!search ? openCreateModal : undefined}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-5">اسم المريض</th>
                  <th className="py-3.5 px-4">رقم الهاتف</th>
                  <th className="py-3.5 px-4">النوع / الميلاد</th>
                  <th className="py-3.5 px-4">التاريخ المرضي</th>
                  <th className="py-3.5 px-5 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((patient) => (
                  <tr
                    key={patient.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(patient.id)}
                        className="text-right font-semibold text-slate-900 hover:text-teal-700 transition-colors"
                      >
                        {patient.full_name}
                      </button>
                      {patient.notes && (
                        <p className="text-xs text-slate-500 mt-0.5 truncate max-w-xs">
                          {patient.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700 text-xs">
                      {patient.phone || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      <span>
                        {patient.gender === 'female'
                          ? 'أنثى'
                          : patient.gender === 'male'
                          ? 'ذكر'
                          : '—'}
                      </span>
                      {patient.birth_date && (
                        <>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="tabular-nums">
                            {formatDateAr(patient.birth_date)}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                      {patient.medical_history || 'لا توجد ملاحظات طبية'}
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(patient.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 text-slate-800 text-xs font-medium hover:bg-slate-200 transition-colors whitespace-nowrap"
                        >
                          ملف المريض
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenChart(patient.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-50 text-teal-700 text-xs font-medium hover:bg-teal-100 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Stethoscope className="w-3.5 h-3.5" />
                          <span>مخطط الأسنان</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(patient)}
                          aria-label="تعديل"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === patient.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeletePatient(patient.id);
                                setConfirmDeleteId(null);
                              }}
                              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[36px] px-2 py-1 rounded-lg text-xs text-slate-600 hover:bg-slate-100"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(patient.id)}
                            aria-label="حذف"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {filtered.map((patient) => (
              <div
                key={patient.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(patient.id)}
                      className="text-base font-bold text-slate-900 hover:text-teal-700 truncate block text-right"
                    >
                      {patient.full_name}
                    </button>
                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500 mt-1">
                      <span>
                        {patient.gender === 'female' ? 'أنثى' : 'ذكر'}
                      </span>
                      {patient.phone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums inline-flex items-center gap-1 text-slate-700">
                            <Phone className="w-3 h-3 text-teal-600" />
                            {patient.phone}
                          </span>
                        </>
                      )}
                      {patient.birth_date && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatDateAr(patient.birth_date)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {patient.medical_history && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5">
                    التاريخ المرضي: {patient.medical_history}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(patient.id)}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 transition-colors flex items-center justify-center"
                  >
                    ملف المريض
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenChart(patient.id)}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-teal-50 text-teal-700 text-xs font-semibold hover:bg-teal-100 transition-colors flex items-center justify-center gap-1.5"
                  >
                    <Stethoscope className="w-4 h-4" />
                    <span>مخطط الأسنان</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(patient)}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50 flex items-center justify-center gap-1"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>تعديل</span>
                  </button>
                  {confirmDeleteId === patient.id ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeletePatient(patient.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-rose-600 text-white text-xs font-medium"
                    >
                      تأكيد الحذف
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(patient.id)}
                      aria-label="حذف"
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Add/Edit Modal */}
      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editingPatient ? 'تعديل بيانات المريض' : 'تسجيل مريض جديد'}
        subtitle="أدخل البيانات الأساسية والتاريخ الطبي للمريض"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              الاسم الكامل *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="مثال: أحمد محمد العلي"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                رقم الهاتف (مع رمز الدولة للواتساب)
              </label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="966501234567"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-left focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                النوع
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setGender('male')}
                  className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors ${
                    gender === 'male'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  ذكر
                </button>
                <button
                  type="button"
                  onClick={() => setGender('female')}
                  className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors ${
                    gender === 'female'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  أنثى
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                تاريخ الميلاد
              </label>
              <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                YYYY-MM-DD
              </span>
            </div>
            <div dir="ltr" lang="en-CA" style={{direction: 'ltr', unicodeBidi: 'isolate'}}>
              <input
                type="date"
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
              />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              الصيغة المطلوبة: <span dir="ltr" className="font-mono">YYYY-MM-DD</span> (مثال: <span dir="ltr" className="font-mono">1995-04-20</span>)
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              التاريخ المرضي / الحساسية والأدوية
            </label>
            <textarea
              rows={2}
              value={medicalHistory}
              onChange={(e) => setMedicalHistory(e.target.value)}
              placeholder="مثال: سكري، ضغط دم، حساسية من البنسلين..."
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ملاحظات إضافية
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أي ملاحظات عامة حول المريض..."
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={closeModal}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors"
            >
              {saving
                ? 'جاري الحفظ...'
                : editingPatient
                ? 'حفظ التعديلات'
                : 'إضافة المريض'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
