import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  FileText,
  History,
  LogOut,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { InformedConsentModal } from './InformedConsentModal';
import { SignaturePad } from './SignaturePad';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { auth } from '../firebase';
import { ApiError, tribuApi } from '../utils/api';
import { canWriteToCloud, saveUserProfileToCloud } from '../utils/cloudStore';
import {
  BLOOD_TYPES,
  calculateAgeFromBirthDate,
  DOCUMENT_TYPES,
  TRAVELER_GENDERS,
  validateMemberProfileInput,
} from '../utils/tribuLogic';
import type {
  BloodType,
  DocumentType,
  MemberUser,
  TravelerGender,
  TravelerLookupProfile,
} from '../types/tribu';

interface CompleteProfileModalProps {
  open: boolean;
  user: MemberUser | null;
  mandatory?: boolean;
  onCompleted: (updatedUser: MemberUser) => void;
  onClose?: () => void;
  onLogout?: () => Promise<void>;
}

export function CompleteProfileModal({
  open,
  user,
  mandatory = false,
  onCompleted,
  onClose,
  onLogout,
}: CompleteProfileModalProps) {
  const [fullName, setFullName] = useState('');
  const [documentType, setDocumentType] = useState<DocumentType>('C.C.');
  const [documentId, setDocumentId] = useState('');
  const [documentIssuePlace, setDocumentIssuePlace] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState<TravelerGender | ''>('');
  const [city, setCity] = useState('Pasto, Nariño');
  const [phone, setPhone] = useState('');
  const [eps, setEps] = useState('');
  const [bloodType, setBloodType] = useState<BloodType | ''>('');
  const [medicalConditions, setMedicalConditions] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [nationality, setNationality] = useState('Colombiana');
  const [consentSignatureDataUrl, setConsentSignatureDataUrl] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [showConsentDoc, setShowConsentDoc] = useState(false);
  const [claimLookupBusy, setClaimLookupBusy] = useState(false);
  const [pendingClaimProfile, setPendingClaimProfile] = useState<TravelerLookupProfile | null>(null);
  const [claimedProfileNotice, setClaimedProfileNotice] = useState('');
  const [docOwnedByOther, setDocOwnedByOther] = useState(false);
  const claimLookupTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    setFullName(user.fullName || '');
    setDocumentType(user.documentType || 'C.C.');
    setDocumentId(user.documentId || '');
    setDocumentIssuePlace(user.documentIssuePlace || '');
    setBirthDate(user.birthDate || '');
    setGender(user.gender || '');
    setCity(user.city || 'Pasto, Nariño');
    setPhone(user.phone || '');
    setEps(user.eps || '');
    setBloodType(user.bloodType || '');
    setMedicalConditions(user.medicalConditions || '');
    setEmergencyContactName(user.emergencyContactName || '');
    setEmergencyPhone(user.emergencyPhone || '');
    setNationality(user.nationality || 'Colombiana');
    setConsentSignatureDataUrl(user.consentSignatureDataUrl || '');
    setConsentAccepted(Boolean(user.consentAcceptedAt));
    setErrors({});
    setPendingClaimProfile(null);
    setClaimedProfileNotice('');
    setDocOwnedByOther(false);
  }, [
    open,
    user?.id,
    user?.profileCompleted,
    user?.consentAcceptedAt,
    user?.documentId,
    user?.documentIssuePlace,
    user?.birthDate,
    user?.phone,
    user?.eps,
    user?.consentSignatureDataUrl,
  ]);

  useEffect(() => {
    return () => {
      if (claimLookupTimerRef.current) window.clearTimeout(claimLookupTimerRef.current);
    };
  }, []);

  useModalDismiss(open && !mandatory && !showConsentDoc, () => {
    if (!mandatory && onClose) onClose();
  });

  if (!open || !user) return null;

  const isEditingExistingConsent = Boolean(user.profileCompleted && user.consentAcceptedAt);
  const nextVersionNumber =
    (user.consentVersions && user.consentVersions.length > 0
      ? user.consentVersions.length
      : isEditingExistingConsent
      ? 1
      : 0) + 1;

  const computedAge = calculateAgeFromBirthDate(birthDate);

  const clearFieldError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field] && !prev.general) return prev;
      const copy = { ...prev };
      delete copy[field];
      delete copy.general;
      return copy;
    });
  };

  const triggerClaimLookup = async (rawDoc: string) => {
    const clean = rawDoc.trim();
    if (clean.length < 5) {
      setPendingClaimProfile(null);
      setDocOwnedByOther(false);
      return;
    }
    setClaimLookupBusy(true);
    try {
      const res = await tribuApi.lookupTravelerByDocument(clean, { mode: 'claim' });
      if (res.ownedByOtherAccount) {
        setDocOwnedByOther(true);
        setPendingClaimProfile(null);
        setErrors((prev) => ({
          ...prev,
          documentId:
            'Este número de documento ya está registrado en otro perfil de Nariño Tribu.',
        }));
      } else if (res.found && res.profile && res.profile.isUnclaimedGuest) {
        setDocOwnedByOther(false);
        setPendingClaimProfile(res.profile);
      } else {
        setDocOwnedByOther(false);
        setPendingClaimProfile(null);
      }
    } catch {
      // Ignore silent lookup error
    } finally {
      setClaimLookupBusy(false);
    }
  };

  const handleApplyClaimedProfile = () => {
    if (!pendingClaimProfile) return;
    const p = pendingClaimProfile;
    if (p.fullName) setFullName(p.fullName);
    if (p.documentType) setDocumentType(p.documentType);
    if (p.documentId) setDocumentId(p.documentId);
    if (p.documentIssuePlace) setDocumentIssuePlace(p.documentIssuePlace);
    if (p.birthDate) setBirthDate(p.birthDate);
    if (p.gender) setGender(p.gender);
    if (p.departureCity) setCity(p.departureCity);
    if (p.phone) setPhone(p.phone);
    if (p.eps) setEps(p.eps);
    if (p.bloodType) setBloodType(p.bloodType);
    if (p.medicalConditions) setMedicalConditions(p.medicalConditions);
    if (p.emergencyContactName) setEmergencyContactName(p.emergencyContactName);
    if (p.emergencyPhone) setEmergencyPhone(p.emergencyPhone);
    if (p.nationality) setNationality(p.nationality);
    if (p.consentSignatureDataUrl) setConsentSignatureDataUrl(p.consentSignatureDataUrl);
    setPendingClaimProfile(null);
    setClaimedProfileNotice(
      'Datos cargados desde tu consentimiento registrado en una salida previa. Revísalos y guarda para vincularlos definitivamente a tu cuenta.'
    );
    setErrors({});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { errors: localErrors, normalized } = validateMemberProfileInput({
      fullName,
      documentType,
      documentId,
      documentIssuePlace,
      birthDate,
      age: computedAge ?? undefined,
      gender,
      city,
      email: user.email,
      phone,
      eps,
      bloodType,
      medicalConditions,
      emergencyContactName,
      emergencyPhone,
      nationality,
      consentSignatureDataUrl,
      consentAccepted,
    });

    if (Object.keys(localErrors).length > 0) {
      setErrors({
        ...localErrors,
        general: localErrors.consentSignatureDataUrl
          ? localErrors.consentSignatureDataUrl
          : localErrors.consentAccepted
          ? localErrors.consentAccepted
          : 'Completa todos los campos obligatorios antes de guardar tu registro.',
      });
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await tribuApi.completeProfile({
        ...normalized,
        consentAccepted: true,
      });
      if (canWriteToCloud()) {
        void saveUserProfileToCloud({
          ...res.user,
          firebaseUid: auth.currentUser?.uid || res.user.firebaseUid,
        });
      }
      onCompleted(res.user);
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors({ ...err.errors, general: err.message });
      } else {
        setErrors({
          general:
            err instanceof Error ? err.message : 'No se pudo guardar tu perfil en este momento.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="complete-profile-title"
        data-testid="complete-profile-modal"
        onClick={(e) => {
          if (!mandatory && onClose && e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5"
      >
        <div className="w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-[#D99B26]/30 bg-[#121715] shadow-2xl">
          {/* Header */}
          <div className="shrink-0 flex items-center justify-between gap-3 px-5 sm:px-6 py-4 bg-[#0E1311] border-b border-[#F3EFE6]/10">
            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] font-mono text-[#EAB344] flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Registro oficial de caminante · Nariño Tribu (RNT 299665)
              </p>
              <h2
                id="complete-profile-title"
                className="font-display text-lg sm:text-xl font-bold text-[#F3EFE6]"
              >
                {mandatory
                  ? 'Completa tus datos para finalizar tu inscripción'
                  : 'Mis datos de registro y consentimiento informado'}
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {mandatory && onLogout && (
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] px-3 py-1.5 text-xs text-[#9AA59F] hover:text-red-300 hover:border-red-400/40"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Salir
                </button>
              )}
              {!mandatory && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar registro de datos"
                  className="w-8 h-8 rounded-full border border-[#F3EFE6]/20 bg-[#181F1C] flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable form */}
          <form onSubmit={handleSubmit} noValidate className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            <p className="text-xs text-[#9AA59F] leading-relaxed rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3.5 py-2.5">
              Estos datos quedan guardados de forma segura en la base de datos de Nariño Tribu para tu
              póliza de asistencia, atención de emergencias y para{' '}
              <strong className="text-[#F3EFE6]">
                comprar directamente tus futuros eventos sin volver a llenar formularios
              </strong>
              .
            </p>

            {isEditingExistingConsent && (
              <div
                data-testid="consent-new-version-notice"
                className="rounded-xl border border-[#D99B26]/40 bg-[#D99B26]/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs"
              >
                <History className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#F3EFE6]">
                    Al guardar se creará la Versión {nextVersionNumber} de tu consentimiento informado
                  </p>
                  <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                    Todas las versiones anteriores que hayas firmado quedarán conservadas
                    permanentemente en tu historial y podrás consultarlas o descargarlas cuando lo
                    necesites.
                  </p>
                </div>
              </div>
            )}

            {errors.general && (
              <p
                role="alert"
                data-testid="complete-profile-error"
                className="text-xs text-red-300 bg-red-950/40 border border-red-500/35 rounded-lg px-3.5 py-2.5"
              >
                {errors.general}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* 1. Nombre completo */}
              <div className="sm:col-span-2">
                <label htmlFor="prof-fullname" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Nombre completo del participante
                </label>
                <input
                  id="prof-fullname"
                  data-testid="prof-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    clearFieldError('fullName');
                  }}
                  placeholder="Nombres y apellidos completos"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                {errors.fullName && <p className="text-[11px] text-red-400 mt-1">{errors.fullName}</p>}
              </div>

              {/* 2. Tipo y número de documento */}
              <div>
                <label htmlFor="prof-doc-type" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Tipo de documento
                </label>
                <select
                  id="prof-doc-type"
                  data-testid="prof-doc-type"
                  value={documentType}
                  onChange={(e) => {
                    setDocumentType(e.target.value as DocumentType);
                    clearFieldError('documentType');
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  {DOCUMENT_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="prof-doc-id" className="block text-xs font-medium text-[#F3EFE6]">
                    Número de documento (Cédula / Pasaporte / ID)
                  </label>
                  {claimLookupBusy && (
                    <span className="text-[10px] font-mono text-[#9AA59F]">Buscando...</span>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <input
                    id="prof-doc-id"
                    data-testid="prof-doc-id"
                    type="text"
                    value={documentId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDocumentId(val);
                      setPendingClaimProfile(null);
                      setClaimedProfileNotice('');
                      setDocOwnedByOther(false);
                      clearFieldError('documentId');
                      if (claimLookupTimerRef.current) {
                        window.clearTimeout(claimLookupTimerRef.current);
                      }
                      if (!isEditingExistingConsent && val.trim().length >= 5) {
                        claimLookupTimerRef.current = window.setTimeout(() => {
                          void triggerClaimLookup(val);
                        }, 450);
                      }
                    }}
                    onBlur={(e) => {
                      if (!isEditingExistingConsent) void triggerClaimLookup(e.target.value);
                    }}
                    placeholder="Ej. 1085123456"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                  />
                  {!isEditingExistingConsent && (
                    <button
                      type="button"
                      data-testid="prof-doc-lookup-btn"
                      disabled={claimLookupBusy || documentId.trim().length < 5}
                      onClick={() => void triggerClaimLookup(documentId)}
                      aria-label="Verificar si tu cédula ya tiene consentimiento previo"
                      className="px-2.5 rounded-lg border border-[#D99B26]/45 bg-[#D99B26]/15 text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-40 transition-colors inline-flex items-center justify-center shrink-0"
                    >
                      <Search className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {errors.documentId && <p className="text-[11px] text-red-400 mt-1">{errors.documentId}</p>}
              </div>

              {pendingClaimProfile && !docOwnedByOther && (
                <div
                  data-testid="claim-profile-found-banner"
                  className="sm:col-span-2 rounded-xl border border-[#3E9E6E]/55 bg-[#3E9E6E]/12 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 text-xs">
                    <p className="font-semibold text-[#3E9E6E] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Este perfil ya está registrado en el sistema
                    </p>
                    <p className="text-[#F3EFE6]">
                      <strong>{pendingClaimProfile.fullName}</strong> ·{' '}
                      <span className="font-mono">
                        {pendingClaimProfile.documentType} {pendingClaimProfile.documentId}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#9AA59F]">
                      Encontramos tu consentimiento guardado de una reserva anterior. Pulsa el botón
                      para cargar tus datos y vincular este perfil a tu cuenta.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="claim-profile-fill-btn"
                    onClick={handleApplyClaimedProfile}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#3E9E6E] px-3.5 py-2 text-xs font-semibold text-[#0B0E0D] hover:bg-[#4cb47f] transition-colors shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Rellenar campos
                  </button>
                </div>
              )}

              {claimedProfileNotice && (
                <div
                  data-testid="claim-profile-applied-notice"
                  className="sm:col-span-2 rounded-lg border border-[#3E9E6E]/40 bg-[#3E9E6E]/10 px-3.5 py-2 text-[11px] text-[#3E9E6E] flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{claimedProfileNotice}</span>
                </div>
              )}

              {docOwnedByOther && !errors.documentId && (
                <div className="sm:col-span-2 rounded-lg border border-red-500/40 bg-red-950/30 px-3.5 py-2 text-[11px] text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Este número de documento ya pertenece a otra cuenta registrada en Nariño Tribu.
                  </span>
                </div>
              )}

              {/* 3. Lugar de expedición */}
              <div>
                <label htmlFor="prof-doc-place" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Lugar de expedición
                </label>
                <input
                  id="prof-doc-place"
                  data-testid="prof-doc-place"
                  type="text"
                  value={documentIssuePlace}
                  onChange={(e) => {
                    setDocumentIssuePlace(e.target.value);
                    clearFieldError('documentIssuePlace');
                  }}
                  placeholder="Ej. Pasto, Nariño"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                {errors.documentIssuePlace && (
                  <p className="text-[11px] text-red-400 mt-1">{errors.documentIssuePlace}</p>
                )}
              </div>

              {/* 4. Fecha de nacimiento / Edad */}
              <div>
                <label htmlFor="prof-birthdate" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Fecha de nacimiento{' '}
                  {computedAge !== null && (
                    <span className="font-mono text-[#EAB344]">· {computedAge} años</span>
                  )}
                </label>
                <input
                  id="prof-birthdate"
                  data-testid="prof-birthdate"
                  type="date"
                  value={birthDate}
                  onChange={(e) => {
                    setBirthDate(e.target.value);
                    clearFieldError('birthDate');
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                />
                {errors.birthDate && <p className="text-[11px] text-red-400 mt-1">{errors.birthDate}</p>}
              </div>

              {/* 5. Correo electrónico (read-only from Google/account) */}
              <div>
                <label htmlFor="prof-email" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Correo electrónico
                </label>
                <input
                  id="prof-email"
                  type="email"
                  value={user.email}
                  readOnly
                  className="w-full rounded-lg border border-[#F3EFE6]/10 bg-[#181F1C] px-3 py-2 text-sm text-[#9AA59F] cursor-not-allowed"
                />
              </div>

              {/* 6. Teléfono / WhatsApp */}
              <div>
                <label htmlFor="prof-phone" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Teléfono / WhatsApp
                </label>
                <input
                  id="prof-phone"
                  data-testid="prof-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    clearFieldError('phone');
                  }}
                  placeholder="Ej. 3101234567"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                />
                {errors.phone && <p className="text-[11px] text-red-400 mt-1">{errors.phone}</p>}
              </div>

              {/* Ciudad de salida & Género */}
              <div>
                <label htmlFor="prof-city" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Ciudad de residencia / salida
                </label>
                <input
                  id="prof-city"
                  data-testid="prof-city"
                  type="text"
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    clearFieldError('city');
                  }}
                  placeholder="Ej. Pasto, Nariño"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                {errors.city && <p className="text-[11px] text-red-400 mt-1">{errors.city}</p>}
              </div>

              <div>
                <label htmlFor="prof-gender" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Género
                </label>
                <select
                  id="prof-gender"
                  data-testid="prof-gender"
                  value={gender}
                  onChange={(e) => {
                    setGender(e.target.value as TravelerGender | '');
                    clearFieldError('gender');
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  <option value="">Seleccionar...</option>
                  {TRAVELER_GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                {errors.gender && <p className="text-[11px] text-red-400 mt-1">{errors.gender}</p>}
              </div>

              {/* 7. EPS o Seguro Médico vigente */}
              <div>
                <label htmlFor="prof-eps" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  EPS o Seguro Médico vigente
                </label>
                <input
                  id="prof-eps"
                  data-testid="prof-eps"
                  type="text"
                  value={eps}
                  onChange={(e) => {
                    setEps(e.target.value);
                    clearFieldError('eps');
                  }}
                  placeholder="Ej. Sura, Sanitas, Nueva EPS..."
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                {errors.eps && <p className="text-[11px] text-red-400 mt-1">{errors.eps}</p>}
              </div>

              {/* 8. Tipo de sangre (RH) */}
              <div>
                <label htmlFor="prof-blood" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Tipo de sangre (RH)
                </label>
                <select
                  id="prof-blood"
                  data-testid="prof-blood"
                  value={bloodType}
                  onChange={(e) => {
                    setBloodType(e.target.value as BloodType | '');
                    clearFieldError('bloodType');
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  <option value="">Seleccionar RH...</option>
                  {BLOOD_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
                {errors.bloodType && <p className="text-[11px] text-red-400 mt-1">{errors.bloodType}</p>}
              </div>

              {/* 9. Alergias, condiciones médicas o medicamentos */}
              <div className="sm:col-span-2">
                <label htmlFor="prof-medical" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Alergias, condiciones médicas o medicamentos
                </label>
                <input
                  id="prof-medical"
                  data-testid="prof-medical"
                  type="text"
                  value={medicalConditions}
                  onChange={(e) => setMedicalConditions(e.target.value)}
                  placeholder="Ej. Ninguna, alergia a penicilina, asma controlada..."
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>

              {/* 10. Contacto de emergencia y parentesco */}
              <div>
                <label htmlFor="prof-emerg-name" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Contacto de emergencia y parentesco
                </label>
                <input
                  id="prof-emerg-name"
                  data-testid="prof-emerg-name"
                  type="text"
                  value={emergencyContactName}
                  onChange={(e) => {
                    setEmergencyContactName(e.target.value);
                    clearFieldError('emergencyContactName');
                  }}
                  placeholder="Ej. María Pérez (Madre)"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                {errors.emergencyContactName && (
                  <p className="text-[11px] text-red-400 mt-1">{errors.emergencyContactName}</p>
                )}
              </div>

              {/* 11. Teléfono del contacto de emergencia */}
              <div>
                <label htmlFor="prof-emerg-phone" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Teléfono del contacto de emergencia
                </label>
                <input
                  id="prof-emerg-phone"
                  data-testid="prof-emerg-phone"
                  type="tel"
                  value={emergencyPhone}
                  onChange={(e) => {
                    setEmergencyPhone(e.target.value);
                    clearFieldError('emergencyPhone');
                  }}
                  placeholder="Ej. 3159876543"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                />
                {errors.emergencyPhone && (
                  <p className="text-[11px] text-red-400 mt-1">{errors.emergencyPhone}</p>
                )}
              </div>

              <div>
                <label htmlFor="prof-nat" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Nacionalidad
                </label>
                <input
                  id="prof-nat"
                  type="text"
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  placeholder="Colombiana"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>

              {/* Cuadro de firma manuscrita debajo de Nacionalidad */}
              <div className="sm:col-span-2 pt-1">
                <SignaturePad
                  value={consentSignatureDataUrl}
                  onChange={(nextSig) => {
                    setConsentSignatureDataUrl(nextSig);
                    clearFieldError('consentSignatureDataUrl');
                  }}
                  error={errors.consentSignatureDataUrl}
                  signerName={fullName}
                />
              </div>
            </div>

            {/* Casilla de visto bueno + texto amarillo clicable */}
            <div
              className={`rounded-xl border p-4 space-y-2 ${
                errors.consentAccepted
                  ? 'border-red-500/55 bg-red-950/20'
                  : consentAccepted
                  ? 'border-[#3E9E6E]/50 bg-[#3E9E6E]/10'
                  : 'border-[#D99B26]/40 bg-[#0B0E0D]'
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  id="prof-consent-checkbox"
                  data-testid="prof-consent-checkbox"
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                    clearFieldError('consentAccepted');
                  }}
                  className="mt-1 h-4 w-4 accent-[#EAB344] rounded cursor-pointer shrink-0"
                />
                <div className="text-xs leading-relaxed space-y-1">
                  <button
                    type="button"
                    data-testid="prof-open-consent-doc"
                    onClick={() => setShowConsentDoc(true)}
                    className="text-left font-semibold text-[#EAB344] hover:text-[#f8cd6c] underline decoration-[#EAB344]/70 underline-offset-2 transition-colors inline-flex items-center gap-1.5"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>He leído el consentimiento informado y acepto términos y condiciones</span>
                  </button>
                  <p className="text-[11px] text-[#9AA59F]">
                    Pulsa las letras amarillas para revisar el documento diligenciado con los datos que
                    acabas de ingresar (Nariño Tribu – RNT 299665).
                  </p>
                </div>
              </div>
              {errors.consentAccepted && (
                <p className="text-xs text-red-400 pl-7">{errors.consentAccepted}</p>
              )}
            </div>

            {errors.general && (
              <p
                role="alert"
                data-testid="complete-profile-error-footer"
                className="text-xs text-red-300 bg-red-950/45 border border-red-500/40 rounded-lg px-3.5 py-2.5 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errors.general}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[#F3EFE6]/10">
              {!mandatory && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-semibold text-[#F3EFE6]"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                data-testid="prof-submit-btn"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
              >
                {submitting ? (
                  'Guardando registro...'
                ) : (
                  <>
                    {consentAccepted ? (
                      <Check className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    )}
                    Guardar datos y aprobar consentimiento
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      <InformedConsentModal
        open={showConsentDoc}
        data={{
          fullName,
          documentType,
          documentId,
          documentIssuePlace,
          birthDate,
          age: computedAge ?? '',
          email: user.email,
          phone,
          eps,
          bloodType,
          medicalConditions,
          emergencyContactName,
          emergencyPhone,
          city,
          signatureDataUrl: consentSignatureDataUrl,
        }}
        onClose={() => setShowConsentDoc(false)}
        onAcceptAndClose={() => {
          setConsentAccepted(true);
          clearFieldError('consentAccepted');
          setShowConsentDoc(false);
        }}
      />
    </>,
    document.body
  );
}
