import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Ban,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Link2,
  MapPin,
  MessageCircle,
  RefreshCw,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { EventWhatsappModal } from './EventWhatsappModal';
import { InformedConsentModal } from '../InformedConsentModal';
import { useModalDismiss } from '../../hooks/useModalDismiss';
import {
  clearCachedSheetsAccessToken,
  connectGoogleSheetsPopup,
  getCachedSheetsAccessToken,
} from '../../firebase';
import { tribuApi } from '../../utils/api';
import {
  createNarinoTribuSpreadsheet,
  syncToExistingSpreadsheet,
} from '../../utils/googleSheets';
import {
  normalizeBlockedDocumentId,
  PRIMARY_ADMIN_EMAIL,
} from '../../utils/adminPermissions';
import {
  buildDatabaseSheets,
  buildEventDatabaseGroups,
  buildExcelXlsxBytes,
  partitionEventDatabaseGroups,
  toggleArchivedEventDatabaseId,
  triggerBrowserDownload,
  type EventDatabaseGroup,
  type ExportSheet,
} from '../../utils/spreadsheetExport';
import {
  extractGoogleSpreadsheetId,
  formatCOP,
  matchesFuzzyQuery,
  normalizeSearchText,
} from '../../utils/tribuLogic';
import {
  extractEventWhatsappRecipients,
  partitionWhatsappRecipients,
} from '../../utils/whatsappCampaign';
import type {
  BlockedDocumentEntry,
  EventWhatsappDispatch,
  Expedition,
  MemberUser,
  Order,
  Reservation,
  SiteConfig,
} from '../../types/tribu';

interface AdminDatabaseTabProps {
  expeditions: Expedition[];
  users: MemberUser[];
  reservations: Reservation[];
  orders: Order[];
  siteConfig: SiteConfig;
  eventWhatsappDispatches?: Record<string, EventWhatsappDispatch>;
  blockedDocuments?: BlockedDocumentEntry[];
  canArchiveDatabase?: boolean;
  canModifyDatabase?: boolean;
  canManageBlockedDocuments?: boolean;
  currentAdminEmail?: string;
  isGuideRole?: boolean;
  newRegistrationsCount?: number;
  openUsersTabSignal?: number;
  onOpenScannerForEvent?: (eventId: string) => void;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onEventWhatsappDispatchesUpdated?: (dispatches: Record<string, EventWhatsappDispatch>) => void;
  onBlockedDocumentsUpdated?: (entries: BlockedDocumentEntry[]) => void;
  onUsersUpdated?: (users: MemberUser[]) => void;
  onMarkUsersSeen?: () => void;
}

type PreviewTable = 'events' | 'archived' | 'users' | 'orders';

interface PendingSyncConfirmation {
  mode: 'existing';
  spreadsheetId: string;
  label: string;
}

export function AdminDatabaseTab({
  expeditions,
  users,
  reservations,
  orders,
  siteConfig,
  eventWhatsappDispatches,
  blockedDocuments = [],
  canArchiveDatabase = true,
  canModifyDatabase = true,
  canManageBlockedDocuments = false,
  currentAdminEmail = '',
  isGuideRole = false,
  newRegistrationsCount = 0,
  openUsersTabSignal = 0,
  onOpenScannerForEvent,
  onSiteConfigUpdated,
  onEventWhatsappDispatchesUpdated,
  onBlockedDocumentsUpdated,
  onUsersUpdated,
  onMarkUsersSeen,
}: AdminDatabaseTabProps) {
  const [sheetsConnected, setSheetsConnected] = useState(() =>
    Boolean(getCachedSheetsAccessToken())
  );
  const [sheetUrlInput, setSheetUrlInput] = useState(
    siteConfig.googleSheets?.spreadsheetUrl || ''
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [previewTab, setPreviewTab] = useState<PreviewTable>('events');
  const [selectedEventId, setSelectedEventId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingSyncConfirmation | null>(null);
  const [viewingConsentUser, setViewingConsentUser] = useState<MemberUser | null>(null);
  const [whatsappModalEventId, setWhatsappModalEventId] = useState<string | null>(null);
  const [manualBlockDocId, setManualBlockDocId] = useState('');
  const [manualBlockReason, setManualBlockReason] = useState('');
  const [usersViewFilter, setUsersViewFilter] = useState<'active' | 'blocked'>('active');
  const tableSectionRef = useRef<HTMLElement | null>(null);

  const openUsersTable = () => {
    setPreviewTab('users');
    setUsersViewFilter('active');
    setSelectedEventId('all');
    if (newRegistrationsCount > 0) {
      onMarkUsersSeen?.();
    }
    window.setTimeout(() => {
      tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  useEffect(() => {
    if (openUsersTabSignal > 0 && canModifyDatabase) {
      openUsersTable();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openUsersTabSignal]);

  const blockedByNormDoc = useMemo(() => {
    const map = new Map<string, BlockedDocumentEntry>();
    for (const entry of blockedDocuments) {
      const key = entry.documentIdNormalized || normalizeBlockedDocumentId(entry.documentIdDisplay);
      if (key) map.set(key, entry);
    }
    return map;
  }, [blockedDocuments]);

  const usersById = useMemo(() => {
    const map = new Map<string, MemberUser>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const handleBlockDocument = async (payload: {
    documentId: string;
    fullName?: string;
    email?: string;
    reason?: string;
  }) => {
    const norm = normalizeBlockedDocumentId(payload.documentId);
    if (!norm) {
      setErrorMsg('Ingresa un número de cédula válido para bloquear.');
      return;
    }
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction(`block-${norm}`);
    try {
      const res = await tribuApi.adminBlockDocument({
        documentId: payload.documentId.trim(),
        fullName: payload.fullName,
        email: payload.email,
        reason: payload.reason?.trim() || undefined,
      });
      onBlockedDocumentsUpdated?.(res.blockedDocuments);
      setManualBlockDocId('');
      setManualBlockReason('');
      setStatusMsg(
        `Cédula ${res.blockedDocument.documentIdDisplay} bloqueada. Esa persona ya no puede ingresar ni registrarse en la página.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo bloquear la cédula.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnblockDocument = async (entry: BlockedDocumentEntry) => {
    const norm = entry.documentIdNormalized || normalizeBlockedDocumentId(entry.documentIdDisplay);
    if (!norm) return;
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction(`unblock-${norm}`);
    try {
      const res = await tribuApi.adminUnblockDocument(norm);
      onBlockedDocumentsUpdated?.(res.blockedDocuments);
      setStatusMsg(`Cédula ${entry.documentIdDisplay} desbloqueada correctamente.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo desbloquear la cédula.');
    } finally {
      setBusyAction(null);
    }
  };

  useModalDismiss(Boolean(pendingConfirm), () => setPendingConfirm(null));

  const sheets = useMemo(
    () => buildDatabaseSheets({ users, reservations, orders }),
    [users, reservations, orders]
  );

  const eventGroups = useMemo(
    () => buildEventDatabaseGroups({ expeditions, reservations, users }),
    [expeditions, reservations, users]
  );

  const { activeGroups, storedGroups } = useMemo(
    () => partitionEventDatabaseGroups(eventGroups, siteConfig.archivedEventDatabaseIds),
    [eventGroups, siteConfig.archivedEventDatabaseIds]
  );

  const whatsappModalGroup = useMemo(
    () => eventGroups.find((g) => g.eventId === whatsappModalEventId) || null,
    [eventGroups, whatsappModalEventId]
  );

  const linkedSheet = siteConfig.googleSheets;
  const totalTravelerRows = sheets[1]?.rows.length ?? 0;

  const ensureAccessToken = async (): Promise<string> => {
    const existing = getCachedSheetsAccessToken();
    if (existing) return existing;
    const result = await connectGoogleSheetsPopup();
    setSheetsConnected(true);
    return result.accessToken;
  };

  const handleConnectGoogleSheets = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction('connect');
    try {
      await connectGoogleSheetsPopup();
      setSheetsConnected(true);
      setStatusMsg(
        'Google Sheets conectado en esta sesión. Ya puedes crear una hoja nueva o vincular una existente.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo conectar con Google Sheets.';
      setErrorMsg(
        msg.includes('popup-closed-by-user')
          ? 'Se cerró la ventana de Google antes de otorgar permisos.'
          : msg
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadExcel = () => {
    const xlsxBytes = buildExcelXlsxBytes(sheets);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBrowserDownload(
      xlsxBytes as unknown as BlobPart,
      `NarinoTribu_BaseDatos_${stamp}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    setStatusMsg('Archivo Excel (.xlsx) descargado con las 3 hojas completas.');
    setErrorMsg('');
  };

  const handleDownloadEventExcel = (group: EventDatabaseGroup) => {
    const xlsxBytes = buildExcelXlsxBytes([group.excelSheet]);
    triggerBrowserDownload(
      xlsxBytes as unknown as BlobPart,
      group.excelFilename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    setStatusMsg(
      `Excel (.xlsx) descargado para "${group.eventTitle} · ${group.dateLabel}" (${group.totalTravelers} viajeros: Nombre, Cédula, Edad, Ciudad de salida, Celular, Comida y Género).`
    );
    setErrorMsg('');
  };

  const handleDownloadEventPaymentsExcel = (group: EventDatabaseGroup) => {
    const xlsxBytes = buildExcelXlsxBytes(group.paymentsSheets);
    triggerBrowserDownload(
      xlsxBytes as unknown as BlobPart,
      group.paymentsExcelFilename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    setStatusMsg(
      `Excel de Pagos (.xlsx) descargado para "${group.eventTitle} · ${group.dateLabel}" (Abonos, Pagos completos, Cancelaciones y Saldos).`
    );
    setErrorMsg('');
  };

  const handleToggleArchiveEventDatabase = async (group: EventDatabaseGroup, archive: boolean) => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction(`archive-${group.eventId}`);
    try {
      const nextIds = toggleArchivedEventDatabaseId(
        siteConfig.archivedEventDatabaseIds,
        group.eventId,
        archive
      );
      const saved = await tribuApi.adminUpdateSiteConfig({
        archivedEventDatabaseIds: nextIds,
      });
      onSiteConfigUpdated(saved.siteConfig);
      if (selectedEventId === group.eventId) {
        setSelectedEventId('all');
      }
      setStatusMsg(
        archive
          ? `Base de datos de "${group.eventTitle} (${group.dateLabel})" guardada en Almacenamiento. Sus datos siguen intactos y puedes restaurarla cuando la necesites.`
          : `Base de datos de "${group.eventTitle} (${group.dateLabel})" restaurada a Bases por Evento.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar el estado de almacenamiento del evento.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSingleSheetExcel = (sheet: ExportSheet, slug: string) => {
    const xlsxBytes = buildExcelXlsxBytes([sheet]);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBrowserDownload(
      xlsxBytes as unknown as BlobPart,
      `NarinoTribu_${slug}_${stamp}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    setStatusMsg(`Documento Excel (.xlsx) de "${sheet.name}" descargado.`);
    setErrorMsg('');
  };

  const handleCreateNewSheet = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction('create');
    try {
      const accessToken = await ensureAccessToken();
      const created = await createNarinoTribuSpreadsheet(accessToken, sheets);
      const saved = await tribuApi.adminUpdateSiteConfig({
        googleSheets: {
          spreadsheetId: created.spreadsheetId,
          spreadsheetUrl: created.spreadsheetUrl,
          spreadsheetTitle: created.spreadsheetTitle,
          lastSyncedAt: new Date().toISOString(),
        },
      });
      onSiteConfigUpdated(saved.siteConfig);
      setSheetUrlInput(created.spreadsheetUrl);
      setStatusMsg(
        `Hoja "${created.spreadsheetTitle}" creada en tu Google Drive y sincronizada con ${users.length} usuarios, ${totalTravelerRows} registros de viajeros y ${orders.length} compras.`
      );
    } catch (err) {
      if (err instanceof Error && err.message.includes('expiró')) {
        clearCachedSheetsAccessToken();
        setSheetsConnected(false);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error al crear la hoja en Google Sheets.');
    } finally {
      setBusyAction(null);
    }
  };

  const requestSyncToExisting = (rawInput: string, label?: string) => {
    setErrorMsg('');
    const parsedId = extractGoogleSpreadsheetId(rawInput);
    if (!parsedId) {
      setErrorMsg(
        'Ingresa un enlace válido de Google Sheets (ej. https://docs.google.com/spreadsheets/d/...) o su ID.'
      );
      return;
    }
    setPendingConfirm({
      mode: 'existing',
      spreadsheetId: parsedId,
      label: label || `Hoja (${parsedId.slice(0, 12)}…)`,
    });
  };

  const executeConfirmedSync = async () => {
    if (!pendingConfirm) return;
    const { spreadsheetId } = pendingConfirm;
    setPendingConfirm(null);
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction('sync');
    try {
      const accessToken = await ensureAccessToken();
      const synced = await syncToExistingSpreadsheet(accessToken, spreadsheetId, sheets);
      const saved = await tribuApi.adminUpdateSiteConfig({
        googleSheets: {
          spreadsheetId: synced.spreadsheetId,
          spreadsheetUrl: synced.spreadsheetUrl,
          spreadsheetTitle: synced.spreadsheetTitle,
          lastSyncedAt: new Date().toISOString(),
        },
      });
      onSiteConfigUpdated(saved.siteConfig);
      setSheetUrlInput(synced.spreadsheetUrl);
      setStatusMsg(
        `Sincronización completada en "${synced.spreadsheetTitle}": ${users.length} usuarios, ${totalTravelerRows} filas de viajeros y ${orders.length} compras.`
      );
    } catch (err) {
      if (err instanceof Error && err.message.includes('expiró')) {
        clearCachedSheetsAccessToken();
        setSheetsConnected(false);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al sincronizar con Google Sheets.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnlinkSheet = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyAction('unlink');
    try {
      const saved = await tribuApi.adminUpdateSiteConfig({
        googleSheets: {
          spreadsheetId: null,
          spreadsheetUrl: null,
          spreadsheetTitle: null,
          lastSyncedAt: null,
        },
      });
      onSiteConfigUpdated(saved.siteConfig);
      setSheetUrlInput('');
      setStatusMsg('Se desvinculó la hoja de Google Sheets (el archivo en tu Drive no se elimina).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo desvincular.');
    } finally {
      setBusyAction(null);
    }
  };

  const effectivePreviewTab: PreviewTable =
    !canModifyDatabase && (previewTab === 'users' || previewTab === 'orders')
      ? 'events'
      : !canArchiveDatabase && previewTab === 'archived'
      ? 'events'
      : previewTab;

  const activeSheet = effectivePreviewTab === 'users' ? sheets[0] : sheets[2];

  const filteredRows = useMemo(() => {
    const hasQuery = normalizeSearchText(searchQuery).length > 0;
    if (!hasQuery) return activeSheet.rows;
    return activeSheet.rows.filter((row) =>
      matchesFuzzyQuery(row.map((cell) => String(cell)).join(' '), searchQuery)
    );
  }, [activeSheet, searchQuery]);

  const { activeUserRows, blockedUserRows } = useMemo(() => {
    if (effectivePreviewTab !== 'users') {
      return { activeUserRows: filteredRows, blockedUserRows: [] as typeof filteredRows };
    }
    const active: typeof filteredRows = [];
    const blocked: typeof filteredRows = [];
    for (const row of filteredRows) {
      const matchedUser = usersById.get(String(row[0]));
      const userDocNorm = matchedUser?.documentId
        ? normalizeBlockedDocumentId(matchedUser.documentId)
        : '';
      if (userDocNorm && blockedByNormDoc.has(userDocNorm)) {
        blocked.push(row);
      } else {
        active.push(row);
      }
    }
    return { activeUserRows: active, blockedUserRows: blocked };
  }, [effectivePreviewTab, filteredRows, usersById, blockedByNormDoc]);

  const displayedRows =
    effectivePreviewTab === 'users'
      ? usersViewFilter === 'blocked'
        ? blockedUserRows
        : activeUserRows
      : filteredRows;

  const isEventListTab = effectivePreviewTab === 'events' || effectivePreviewTab === 'archived';
  const currentTabEventGroups = effectivePreviewTab === 'archived' ? storedGroups : activeGroups;

  const visibleEventGroups = useMemo(() => {
    const hasQuery = normalizeSearchText(searchQuery).length > 0;
    return currentTabEventGroups
      .filter((group) => selectedEventId === 'all' || group.eventId === selectedEventId)
      .map((group) => {
        if (!hasQuery) {
          return { group, rows: group.sheet.rows };
        }
        const metaText = `${group.eventTitle} ${group.municipality} ${group.ecosystem} ${group.dateLabel}`;
        const titleMatches = matchesFuzzyQuery(metaText, searchQuery);
        const matchingRows = group.sheet.rows.filter((row) =>
          matchesFuzzyQuery(row.map((cell) => String(cell)).join(' '), searchQuery)
        );
        return {
          group,
          rows: titleMatches && matchingRows.length === 0 ? group.sheet.rows : matchingRows,
          matched: titleMatches || matchingRows.length > 0,
        };
      })
      .filter((entry) => !hasQuery || entry.matched);
  }, [currentTabEventGroups, selectedEventId, searchQuery]);

  return (
    <div className="space-y-8">
      {/* KPI summary */}
      {canModifyDatabase ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            data-testid="db-users-kpi-card"
            onClick={openUsersTable}
            className="text-left rounded-xl border border-[#F3EFE6]/12 bg-[#121715] p-5 space-y-1 hover:border-[#D99B26]/65 hover:bg-[#171E1B] transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#9AA59F] group-hover:text-[#EAB344] transition-colors">
                Usuarios registrados
              </p>
              {newRegistrationsCount > 0 ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#D99B26] text-[#0B0E0D] text-[10px] font-bold font-mono tabular-nums animate-pulse">
                  +{newRegistrationsCount} nuevo{newRegistrationsCount === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="text-[10px] font-mono text-[#D99B26] opacity-75 group-hover:opacity-100">
                  Ver lista →
                </span>
              )}
            </div>
            <p data-testid="db-users-count" className="font-mono text-2xl font-bold text-[#F3EFE6] tabular-nums">
              {users.length}
            </p>
          </button>
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
            <p className="text-xs text-[#9AA59F]">Viajeros en reservas</p>
            <p data-testid="db-travelers-count" className="font-mono text-2xl font-bold text-[#EAB344] tabular-nums">
              {totalTravelerRows}
            </p>
          </div>
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
            <p className="text-xs text-[#9AA59F]">Compras en tienda</p>
            <p data-testid="db-orders-count" className="font-mono text-2xl font-bold text-[#3E9E6E] tabular-nums">
              {orders.length}
            </p>
          </div>
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
            <p className="text-xs text-[#9AA59F]">Google Sheets</p>
            <p className="font-mono text-sm font-semibold text-[#F3EFE6] pt-1 truncate">
              {linkedSheet?.spreadsheetId ? 'Hoja vinculada' : 'Sin vincular'}
            </p>
          </div>
        </div>
      ) : (
        <div
          data-testid="db-guide-notice"
          className="rounded-xl border border-[#D99B26]/30 bg-[#121715] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#EAB344]">
              Consulta de bases y descarga en Excel
            </p>
            <p className="text-xs text-[#9AA59F] leading-relaxed">
              Como <strong className="text-[#F3EFE6]">{isGuideRole ? 'Líder de Expedición' : 'miembro del equipo'}</strong>{' '}
              puedes consultar las listas de viajeros de cada evento, descargar el archivo Excel (.xlsx)
              y usar el Escáner QR de asistencia. No está permitido modificar, archivar ni editar otros datos.
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0 font-mono text-xs">
            <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3.5 py-2">
              <span className="text-[#9AA59F] block text-[10px]">Eventos activos</span>
              <span className="text-[#F3EFE6] font-bold text-base tabular-nums">{activeGroups.length}</span>
            </div>
            <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3.5 py-2">
              <span className="text-[#9AA59F] block text-[10px]">Viajeros</span>
              <span className="text-[#EAB344] font-bold text-base tabular-nums">{totalTravelerRows}</span>
            </div>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-xl border border-[#3E9E6E]/40 bg-[#181F1C] px-4 py-3 flex items-center gap-2 text-xs text-[#F3EFE6]">
          <CheckCircle2 className="w-4 h-4 text-[#3E9E6E] shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Export + Google Sheets Grid */}
      {canModifyDatabase && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Excel Export */}
        <section className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
              Exportar base de datos a Excel
            </h2>
            <p className="text-xs text-[#9AA59F] leading-relaxed">
              Descarga un libro de Excel (.xlsx) con 3 pestañas separadas: Usuarios Registrados,
              Reservas con datos completos de viajeros/acompañantes y Compras de la Tienda.
            </p>
          </div>

          <button
            type="button"
            data-testid="export-excel-btn"
            onClick={handleDownloadExcel}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Descargar libro completo en Excel (.xlsx)
          </button>

          <div className="pt-2 border-t border-[#F3EFE6]/10 space-y-2">
            <p className="text-[11px] font-mono text-[#9AA59F]">Descarga individual en Excel (.xlsx):</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownloadSingleSheetExcel(sheets[0], 'Usuarios_Registrados')}
                className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
              >
                Usuarios (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSingleSheetExcel(sheets[1], 'Reservas_Viajeros')}
                className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
              >
                Reservas y Viajeros (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSingleSheetExcel(sheets[2], 'Compras_Tienda')}
                className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
              >
                Compras Tienda (.xlsx)
              </button>
            </div>
          </div>
        </section>

        {/* Direct Google Sheets Integration */}
        <section className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
              <Link2 className="w-5 h-5 text-[#3E9E6E]" aria-hidden="true" />
              Vincular con Google Sheets (Google Drive)
            </h2>
            <p className="text-xs text-[#9AA59F] leading-relaxed">
              Crea una hoja nueva en tu Google Drive o vincula una existente para sincronizar
              directamente usuarios, viajeros y compras en 3 pestañas organizadas.
            </p>
          </div>

          {!sheetsConnected ? (
            <button
              type="button"
              onClick={handleConnectGoogleSheets}
              disabled={busyAction !== null}
              data-testid="connect-google-sheets-btn"
              className="w-full py-2.5 px-4 rounded-lg bg-white text-[#1f1f1f] text-sm font-medium hover:bg-neutral-100 disabled:opacity-60 flex items-center justify-center gap-3 transition-colors shadow-sm"
            >
              <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>
                {busyAction === 'connect'
                  ? 'Conectando con Google...'
                  : 'Conectar con Google Sheets'}
              </span>
            </button>
          ) : (
            <p className="text-xs font-mono text-[#3E9E6E]">
              Sesión de Google Sheets autorizada en memoria para esta ventana.
            </p>
          )}

          {linkedSheet?.spreadsheetId && linkedSheet.spreadsheetUrl && (
            <div className="rounded-lg border border-[#3E9E6E]/35 bg-[#0B0E0D] p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F3EFE6] truncate">
                    {linkedSheet.spreadsheetTitle || 'Hoja de Nariño Tribu'}
                  </p>
                  <p className="text-[11px] font-mono text-[#9AA59F] mt-0.5">
                    Última sincronización:{' '}
                    {linkedSheet.lastSyncedAt
                      ? new Date(linkedSheet.lastSyncedAt).toLocaleString('es-CO')
                      : 'Pendiente'}
                  </p>
                </div>
                <a
                  href={linkedSheet.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#EAB344] hover:underline shrink-0"
                >
                  Abrir hoja
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    requestSyncToExisting(
                      linkedSheet.spreadsheetId!,
                      linkedSheet.spreadsheetTitle || 'Hoja vinculada'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f] disabled:opacity-60"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {busyAction === 'sync' ? 'Sincronizando...' : 'Sincronizar ahora'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleUnlinkSheet}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#9AA59F] hover:text-red-300"
                >
                  <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                  Desvincular
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2.5 pt-2 border-t border-[#F3EFE6]/10">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleCreateNewSheet}
              className="w-full py-2.5 px-4 rounded-lg border border-[#3E9E6E]/50 bg-[#181F1C] text-xs font-semibold text-[#3E9E6E] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] disabled:opacity-60 transition-colors"
            >
              {busyAction === 'create'
                ? 'Creando hoja en Google Drive...'
                : 'Crear nueva hoja de Nariño Tribu en Google Drive'}
            </button>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={sheetUrlInput}
                onChange={(e) => setSheetUrlInput(e.target.value)}
                placeholder="Pega enlace o ID de una hoja existente..."
                aria-label="Enlace o ID de Google Sheets"
                className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
              />
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => requestSyncToExisting(sheetUrlInput)}
                className="px-3.5 py-2 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-60 whitespace-nowrap"
              >
                Vincular y sincronizar
              </button>
            </div>
          </div>
        </section>
      </div>
      )}

      {/* Per-event databases + Users & Store tables */}
      <section ref={tableSectionRef} className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5 scroll-mt-24">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tablas de la base de datos">
            <Database className="w-4 h-4 text-[#D99B26] mr-1" aria-hidden="true" />
            {(
              [
                {
                  id: 'events' as const,
                  label: `Bases por Evento (${activeGroups.length})`,
                  icon: null,
                  testId: 'db-events-tab',
                  visible: true,
                },
                {
                  id: 'archived' as const,
                  label: `Almacenamiento (${storedGroups.length})`,
                  icon: 'archive' as const,
                  testId: 'db-archived-tab',
                  visible: canArchiveDatabase,
                },
                {
                  id: 'users' as const,
                  label: `Usuarios (${sheets[0].rows.length})`,
                  icon: null,
                  testId: 'db-users-tab',
                  visible: canModifyDatabase,
                },
                {
                  id: 'orders' as const,
                  label: `Tienda (${sheets[2].rows.length})`,
                  icon: null,
                  testId: 'db-orders-tab',
                  visible: canModifyDatabase,
                },
              ]
            )
              .filter((tab) => tab.visible)
              .map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={tab.testId}
                  onClick={() => {
                    if (tab.id === 'users') {
                      openUsersTable();
                    } else {
                      setPreviewTab(tab.id);
                      setSelectedEventId('all');
                    }
                  }}
                  aria-pressed={effectivePreviewTab === tab.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    effectivePreviewTab === tab.id
                      ? 'bg-[#D99B26] text-[#0B0E0D]'
                      : 'border border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
                  }`}
                >
                  {tab.icon === 'archive' && <Archive className="w-3.5 h-3.5" aria-hidden="true" />}
                  {tab.label}
                  {tab.id === 'users' && newRegistrationsCount > 0 && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold font-mono tabular-nums">
                      +{newRegistrationsCount}
                    </span>
                  )}
                </button>
              ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full xl:w-auto">
            {isEventListTab && (
              <select
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                aria-label="Seleccionar evento"
                data-testid="db-event-selector"
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-1.5 text-xs text-[#F3EFE6] sm:max-w-[230px]"
              >
                <option value="all">
                  {previewTab === 'archived'
                    ? `Todas las fechas en almacenamiento (${currentTabEventGroups.length})`
                    : `Todas las fechas (${currentTabEventGroups.length})`}
                </option>
                {currentTabEventGroups.map((g) => (
                  <option key={g.eventId} value={g.eventId}>
                    {g.eventTitle} · {g.dateLabel} ({g.totalTravelers})
                  </option>
                ))}
              </select>
            )}

            <div className="relative w-full sm:w-56">
              <Search
                className="w-3.5 h-3.5 text-[#9AA59F] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isEventListTab ? 'Filtrar evento o viajero...' : 'Filtrar registros...'
                }
                aria-label="Filtrar registros de la tabla"
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] pl-8 pr-3 py-1.5 text-xs text-[#F3EFE6]"
              />
            </div>
          </div>
        </div>

        {isEventListTab ? (
          <div className="space-y-5" data-testid={effectivePreviewTab === 'archived' ? 'archived-databases-list' : 'event-databases-list'}>
            {effectivePreviewTab === 'archived' && canArchiveDatabase && (
              <div className="rounded-xl border border-[#D99B26]/25 bg-[#0B0E0D]/80 px-4 py-3 flex items-start gap-2.5 text-xs text-[#9AA59F]">
                <Archive className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  <strong className="text-[#F3EFE6]">Almacenamiento de bases archivadas:</strong>{' '}
                  aquí se guardan las bases de datos que ocultas de la vista principal. Ningún dato
                  ni reserva se pierde: puedes consultarlas, descargar su Excel (.xlsx) o
                  restaurarlas en cualquier momento.
                </p>
              </div>
            )}

            {visibleEventGroups.length === 0 ? (
              <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] px-5 py-10 text-center space-y-2">
                {effectivePreviewTab === 'archived' && storedGroups.length === 0 ? (
                  <>
                    <Archive className="w-6 h-6 text-[#9AA59F]/60 mx-auto" aria-hidden="true" />
                    <p className="text-xs font-medium text-[#F3EFE6]">
                      No tienes bases de datos en almacenamiento todavía.
                    </p>
                    <p className="text-xs text-[#9AA59F] max-w-md mx-auto">
                      Usa el botón <strong className="text-[#EAB344]">Archivar</strong> en cualquier
                      evento para moverlo aquí sin perder sus registros ni su exportación en Excel.
                    </p>
                  </>
                ) : effectivePreviewTab === 'events' && activeGroups.length === 0 && storedGroups.length > 0 && canArchiveDatabase ? (
                  <>
                    <Archive className="w-6 h-6 text-[#EAB344] mx-auto" aria-hidden="true" />
                    <p className="text-xs font-medium text-[#F3EFE6]">
                      Todas las bases de datos de eventos están guardadas en Almacenamiento ({storedGroups.length}).
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTab('archived');
                        setSelectedEventId('all');
                      }}
                      className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#121715] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      Ver Almacenamiento
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-[#9AA59F]">
                    No se encontraron bases de datos de eventos que coincidan con tu búsqueda.
                  </p>
                )}
              </div>
            ) : (
              visibleEventGroups.map(({ group, rows }) => (
                <article
                  key={group.eventId}
                  data-testid={`event-db-card-${group.eventId}`}
                  className="rounded-xl border border-[#F3EFE6]/12 bg-[#0E1311] overflow-hidden"
                >
                  {/* Event DB Header */}
                  <div className="px-5 py-4 border-b border-[#F3EFE6]/10 bg-[#0B0E0D]/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-[#F3EFE6] truncate">
                          {group.eventTitle}
                        </h3>
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded bg-[#D99B26]/15 border border-[#D99B26]/40 text-[#EAB344]">
                          <Calendar className="w-3 h-3" aria-hidden="true" />
                          {group.dateLabel}
                        </span>
                        {previewTab === 'archived' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[#D99B26]/15 border border-[#D99B26]/35 text-[#EAB344]">
                            <Archive className="w-2.5 h-2.5" aria-hidden="true" />
                            En almacenamiento
                          </span>
                        )}
                        {group.isArchived && (
                          <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[#181F1C] border border-[#F3EFE6]/15 text-[#9AA59F]">
                            Histórico
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#9AA59F]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#3E9E6E]" aria-hidden="true" />
                          {group.municipality}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#F3EFE6]">
                          <Users className="w-3 h-3 text-[#EAB344]" aria-hidden="true" />
                          {group.totalReservations}{' '}
                          {group.totalReservations === 1 ? 'reserva' : 'reservas'} ·{' '}
                          {group.totalTravelers}{' '}
                          {group.totalTravelers === 1 ? 'viajero' : 'viajeros'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-mono">
                      <span className="inline-flex items-center gap-1 text-[#5FD398] tabular-nums">
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Asistieron: {group.checkedInTravelers}/{group.totalTravelers}
                      </span>
                      <span className="text-[#3E9E6E] tabular-nums">
                        Pagadas: {group.paidReservations}
                      </span>
                      <span className="text-[#EAB344] tabular-nums">
                        Pendientes: {group.pendingReservations}
                      </span>
                      {group.cancelledReservations > 0 && (
                        <span className="text-[#9AA59F] tabular-nums">
                          Canceladas: {group.cancelledReservations}
                        </span>
                      )}
                      {canModifyDatabase && (
                        <span className="text-[#F3EFE6] font-semibold tabular-nums sm:border-l sm:border-[#F3EFE6]/15 sm:pl-3">
                          Verificado: {formatCOP(group.verifiedRevenueCOP)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Event DB Table */}
                  {rows.length === 0 ? (
                    <div className="px-5 py-7 text-center text-xs text-[#9AA59F]">
                      {group.totalTravelers === 0
                        ? 'Base de datos creada automáticamente para este evento. Aún no hay viajeros registrados.'
                        : 'Ningún registro de este evento coincide con el filtro actual.'}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#0B0E0D] border-b border-[#F3EFE6]/10 text-[#EAB344] font-mono">
                            {group.sheet.headers.map((header) => (
                              <th
                                key={header}
                                className="px-3 py-2.5 whitespace-nowrap font-semibold"
                              >
                                {header}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F3EFE6]/8">
                          {rows.map((row, rIdx) => {
                            const isCheckedInRow = String(row[1] || '').startsWith('Asistió');
                            return (
                              <tr
                                key={rIdx}
                                data-checked-in={isCheckedInRow ? 'true' : 'false'}
                                className={
                                  isCheckedInRow
                                    ? 'bg-[#102B1F]/85 hover:bg-[#143728] border-l-2 border-l-[#3E9E6E]'
                                    : 'hover:bg-[#181F1C]/60'
                                }
                              >
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`px-3 py-2 whitespace-nowrap max-w-[240px] truncate ${
                                      isCheckedInRow ? 'text-[#E6F8EE]' : 'text-[#F3EFE6]/90'
                                    }`}
                                  >
                                    {cIdx === 1 && isCheckedInRow ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3E9E6E] text-[#07150E] font-semibold text-[11px]">
                                        <UserCheck className="w-3 h-3" aria-hidden="true" />
                                        {String(cell)}
                                      </span>
                                    ) : (
                                      String(cell)
                                    )}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Bottom Footer with Info Above + QR Scanner, Archive/Restore & Excel Download Buttons */}
                  <div className="px-5 py-3.5 border-t border-[#F3EFE6]/10 bg-[#0B0E0D]/90 flex flex-col gap-3">
                    <p className="text-[11px] font-mono text-[#9AA59F] leading-relaxed">
                      <strong className="text-[#F3EFE6]">{group.eventTitle}</strong> ·{' '}
                      <span className="text-[#EAB344]">{group.dateLabel}</span> · {group.totalTravelers}{' '}
                      {group.totalTravelers === 1 ? 'viajero' : 'viajeros'} ·{' '}
                      Excel (.xlsx): Nombre completo, Cédula, Edad,
                      Ciudad de salida, Celular, Comida y Género
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {canModifyDatabase && (() => {
                        const extracted = extractEventWhatsappRecipients({
                          reservations: group.reservations,
                          users,
                        });
                        const dispatch = eventWhatsappDispatches?.[group.eventId];
                        const { pending, sent } = partitionWhatsappRecipients(
                          extracted.recipients,
                          dispatch?.sentRecipients
                        );
                        const hasNumbers = extracted.recipients.length > 0;
                        const label =
                          hasNumbers && pending.length > 0
                            ? `WhatsApp (${pending.length})`
                            : hasNumbers && pending.length === 0 && sent.length > 0
                            ? `WhatsApp · Enviado (${sent.length})`
                            : 'Mensaje WhatsApp';
                        return (
                          <button
                            type="button"
                            data-testid={`event-whatsapp-btn-${group.eventId}`}
                            onClick={() => setWhatsappModalEventId(group.eventId)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#25D366]/55 bg-[#0E1D15] text-xs font-semibold text-[#6EE2A7] hover:bg-[#25D366] hover:text-[#0B0E0D] transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            {label}
                          </button>
                        );
                      })()}
                      {onOpenScannerForEvent && effectivePreviewTab === 'events' && (
                        <button
                          type="button"
                          data-testid={`event-open-scanner-${group.eventId}`}
                          onClick={() => onOpenScannerForEvent(group.expeditionId)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E9E6E]/55 bg-[#102B1F] text-xs font-semibold text-[#6EE2A7] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] transition-colors"
                        >
                          <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                          Escáner QR
                        </button>
                      )}
                      {canArchiveDatabase &&
                        (effectivePreviewTab === 'archived' ? (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            data-testid={`event-unarchive-${group.eventId}`}
                            aria-label={`Restaurar base de datos de ${group.eventTitle}`}
                            onClick={() => handleToggleArchiveEventDatabase(group, false)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E9E6E]/45 bg-[#181F1C] text-xs font-semibold text-[#3E9E6E] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] disabled:opacity-60 transition-colors"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                            {busyAction === `archive-${group.eventId}` ? 'Restaurando...' : 'Restaurar'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            data-testid={`event-archive-${group.eventId}`}
                            aria-label={`Archivar base de datos de ${group.eventTitle}`}
                            onClick={() => handleToggleArchiveEventDatabase(group, true)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-medium text-[#9AA59F] hover:text-[#EAB344] hover:border-[#D99B26]/50 disabled:opacity-60 transition-colors"
                          >
                            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                            {busyAction === `archive-${group.eventId}` ? 'Archivando...' : 'Archivar'}
                          </button>
                        ))}
                      {!isGuideRole && (
                        <button
                          type="button"
                          data-testid={`event-export-payments-excel-${group.eventId}`}
                          onClick={() => handleDownloadEventPaymentsExcel(group)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#3E9E6E]/55 bg-[#0F241A] text-xs font-semibold text-[#6EE2A7] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] transition-colors"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                          Excel Pagos (.xlsx)
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`event-export-excel-${group.eventId}`}
                        onClick={() => handleDownloadEventExcel(group)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                        Descargar Excel (.xlsx)
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {effectivePreviewTab === 'users' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F3EFE6]/10 bg-[#121715] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="users-subtab-active"
                    onClick={() => setUsersViewFilter('active')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      usersViewFilter === 'active'
                        ? 'border-[#3E9E6E]/60 bg-[#0F241A] text-[#6EE2A7]'
                        : 'border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Personas activas ({activeUserRows.length})
                  </button>
                  <button
                    type="button"
                    data-testid="users-subtab-blocked"
                    onClick={() => setUsersViewFilter('blocked')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      usersViewFilter === 'blocked'
                        ? 'border-red-500/60 bg-red-950/60 text-red-200'
                        : 'border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:text-red-200 hover:border-red-500/35'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                    Bloqueadas ({Math.max(blockedUserRows.length, blockedDocuments.length)})
                  </button>
                </div>
                <span className="text-[11px] text-[#9AA59F]">
                  {usersViewFilter === 'active'
                    ? 'Las personas bloqueadas se mueven automáticamente a la pestaña Bloqueadas.'
                    : 'Lista separada de personas y cédulas bloqueadas. Desbloquéalas aquí para devolverlas a Activas.'}
                </span>
              </div>
            )}

            {effectivePreviewTab === 'users' &&
              usersViewFilter === 'blocked' &&
              (canManageBlockedDocuments || blockedDocuments.length > 0) && (
              <div
                data-testid="blocked-documents-panel"
                className="rounded-xl border border-red-500/30 bg-[#141010] p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-200">
                    <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                    <span>
                      Bloqueo de ingreso por número de cédula ({blockedDocuments.length})
                    </span>
                  </div>
                  <span className="text-[11px] text-[#9AA59F]">
                    Una cédula bloqueada queda fuera de inicio de sesión y nuevos registros.
                  </span>
                </div>

                {canManageBlockedDocuments && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleBlockDocument({
                        documentId: manualBlockDocId,
                        reason: manualBlockReason,
                      });
                    }}
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="text"
                      value={manualBlockDocId}
                      onChange={(e) => setManualBlockDocId(e.target.value)}
                      placeholder="Número de cédula a bloquear..."
                      aria-label="Número de cédula a bloquear"
                      data-testid="manual-block-doc-input"
                      className="sm:w-56 rounded-lg border border-red-500/30 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6]"
                    />
                    <input
                      type="text"
                      value={manualBlockReason}
                      onChange={(e) => setManualBlockReason(e.target.value)}
                      placeholder="Motivo (opcional)"
                      aria-label="Motivo del bloqueo"
                      data-testid="manual-block-reason-input"
                      className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                    />
                    <button
                      type="submit"
                      disabled={busyAction !== null || !manualBlockDocId.trim()}
                      data-testid="manual-block-doc-submit"
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap transition-colors"
                    >
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                      Bloquear cédula
                    </button>
                  </form>
                )}

                {blockedDocuments.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {blockedDocuments.map((entry) => {
                      const norm =
                        entry.documentIdNormalized ||
                        normalizeBlockedDocumentId(entry.documentIdDisplay);
                      return (
                        <div
                          key={norm}
                          data-testid={`blocked-doc-chip-${norm}`}
                          className="inline-flex items-center gap-2 rounded-lg border border-red-500/35 bg-[#0B0E0D] px-3 py-1.5 text-[11px]"
                        >
                          <span className="font-mono font-semibold text-red-200">
                            {entry.documentIdDisplay}
                          </span>
                          {entry.fullName && (
                            <span className="text-[#9AA59F]">{entry.fullName}</span>
                          )}
                          {entry.reason && (
                            <span className="text-[#9AA59F] italic max-w-[180px] truncate">
                              · {entry.reason}
                            </span>
                          )}
                          {canManageBlockedDocuments && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleUnblockDocument(entry)}
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 border border-[#3E9E6E]/45 bg-[#0F241A] text-[#6EE2A7] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] font-semibold transition-colors disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                              Desbloquear
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0E1311] overflow-hidden">
            {displayedRows.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#9AA59F]">
                {effectivePreviewTab === 'users'
                  ? usersViewFilter === 'blocked'
                    ? 'No hay personas bloqueadas en esta lista.'
                    : 'No hay personas activas para mostrar.'
                  : 'No hay registros para mostrar en esta tabla.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0B0E0D] border-b border-[#F3EFE6]/10 text-[#EAB344] font-mono">
                      {effectivePreviewTab === 'users' && (
                        <th className="px-3 py-2.5 whitespace-nowrap font-semibold">Estado / Acceso</th>
                      )}
                      {effectivePreviewTab === 'users' && (
                        <th className="px-3 py-2.5 whitespace-nowrap font-semibold">Documento</th>
                      )}
                      {activeSheet.headers.map((header) => (
                        <th key={header} className="px-3 py-2.5 whitespace-nowrap font-semibold">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3EFE6]/8">
                    {displayedRows.map((row, rIdx) => {
                      const matchedUser =
                        effectivePreviewTab === 'users' ? usersById.get(String(row[0])) : undefined;
                      const userDocNorm = matchedUser?.documentId
                        ? normalizeBlockedDocumentId(matchedUser.documentId)
                        : '';
                      const blockedEntry = userDocNorm ? blockedByNormDoc.get(userDocNorm) : undefined;
                      const userEmailLower = (matchedUser?.email || '').trim().toLowerCase();
                      const isProtectedAccount =
                        userEmailLower === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
                        (Boolean(currentAdminEmail) &&
                          userEmailLower === currentAdminEmail.trim().toLowerCase());
                      return (
                        <tr
                          key={rIdx}
                          className={
                            blockedEntry
                              ? 'bg-red-950/25 hover:bg-red-950/40'
                              : 'hover:bg-[#181F1C]/60'
                          }
                        >
                          {effectivePreviewTab === 'users' && (
                            <td className="px-3 py-2 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                {blockedEntry ? (
                                  <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-red-500/20 border border-red-500/45 text-[10px] font-mono font-bold text-red-200">
                                    <Ban className="w-3 h-3" aria-hidden="true" />
                                    Bloqueada
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-[#3E9E6E]/15 border border-[#3E9E6E]/35 text-[10px] font-mono font-semibold text-[#6EE2A7]">
                                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                                    Activa
                                  </span>
                                )}
                                {canManageBlockedDocuments && matchedUser && !isProtectedAccount && (
                                  blockedEntry ? (
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      data-testid={`unblock-user-${matchedUser.id}`}
                                      onClick={() => void handleUnblockDocument(blockedEntry)}
                                      className="inline-flex items-center gap-1 rounded-md border border-[#3E9E6E]/50 bg-[#0F241A] px-2 py-1 text-[10px] font-semibold text-[#6EE2A7] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] transition-colors disabled:opacity-50"
                                    >
                                      Desbloquear
                                    </button>
                                  ) : matchedUser.documentId ? (
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      data-testid={`block-user-${matchedUser.id}`}
                                      onClick={() =>
                                        void handleBlockDocument({
                                          documentId: matchedUser.documentId!,
                                          fullName: matchedUser.fullName,
                                          email: matchedUser.email,
                                          reason: 'Bloqueado desde panel de usuarios',
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-red-500/45 bg-red-950/40 px-2 py-1 text-[10px] font-semibold text-red-200 hover:bg-red-600 hover:text-white transition-colors disabled:opacity-50"
                                    >
                                      <Ban className="w-3 h-3" aria-hidden="true" />
                                      Bloquear cédula
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-[#9AA59F]">Sin cédula</span>
                                  )
                                )}
                              </div>
                            </td>
                          )}
                          {effectivePreviewTab === 'users' && (
                            <td className="px-3 py-2 whitespace-nowrap">
                              {matchedUser?.consentAcceptedAt ? (
                                <button
                                  type="button"
                                  data-testid={`admin-view-consent-${matchedUser.id}`}
                                  onClick={() => setViewingConsentUser(matchedUser)}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#D99B26]/45 bg-[#D99B26]/12 px-2 py-1 text-[11px] font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors"
                                >
                                  <FileText className="w-3 h-3" aria-hidden="true" />
                                  Ver consentimiento
                                  {(matchedUser.consentVersions?.length || 0) > 1
                                    ? ` (${matchedUser.consentVersions!.length})`
                                    : ''}
                                </button>
                              ) : (
                                <span className="text-[11px] text-[#9AA59F]">Pendiente</span>
                              )}
                            </td>
                          )}
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="px-3 py-2 text-[#F3EFE6]/90 whitespace-nowrap max-w-[240px] truncate"
                            >
                              {String(cell)}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-5 py-3.5 border-t border-[#F3EFE6]/10 bg-[#0B0E0D]/90 flex flex-col gap-3">
              <p className="text-[11px] font-mono text-[#9AA59F]">
                {effectivePreviewTab === 'users'
                  ? usersViewFilter === 'blocked'
                    ? 'Personas bloqueadas'
                    : 'Personas activas'
                  : activeSheet.name}{' '}
                · {displayedRows.length}{' '}
                {displayedRows.length === 1 ? 'registro' : 'registros'}
              </p>
              <button
                type="button"
                onClick={() =>
                  handleDownloadSingleSheetExcel(
                    activeSheet,
                    previewTab === 'users' ? 'Usuarios_Registrados' : 'Compras_Tienda'
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors self-start sm:self-auto"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                Descargar Excel (.xlsx)
              </button>
            </div>
          </div>
          </div>
        )}
      </section>

      {/* Mandatory Explicit Confirmation Modal before modifying an existing Google Sheet */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sheets-confirm-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingConfirm(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#D99B26]/40 bg-[#121715] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 id="sheets-confirm-title" className="font-display text-base font-bold text-[#F3EFE6]">
                    Confirmar actualización en Google Sheets
                  </h3>
                <p className="text-xs text-[#9AA59F] leading-relaxed">
                  Se actualizarán las pestañas{' '}
                  <strong className="text-[#F3EFE6]">Usuarios Registrados</strong>,{' '}
                  <strong className="text-[#F3EFE6]">Reservas y Viajeros</strong> y{' '}
                  <strong className="text-[#F3EFE6]">Compras Tienda</strong> en{' '}
                  <strong className="text-[#EAB344]">{pendingConfirm.label}</strong>.
                </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                aria-label="Cerrar confirmación"
                className="w-8 h-8 rounded-lg border border-[#F3EFE6]/15 flex items-center justify-center text-[#9AA59F] hover:text-[#F3EFE6] shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <ul className="text-xs font-mono text-[#9AA59F] bg-[#0B0E0D] rounded-lg p-3 space-y-1 border border-[#F3EFE6]/10">
              <li>• {users.length} usuarios registrados</li>
              <li>• {totalTravelerRows} filas de viajeros y acompañantes</li>
              <li>• {orders.length} compras de la tienda</li>
            </ul>

            <p className="text-[11px] text-[#9AA59F]">
              Los datos existentes en esas 3 pestañas serán reemplazados por la versión actual de la
              base de datos. Otras pestañas del archivo no se modifican.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-semibold text-[#F3EFE6] hover:border-[#F3EFE6]/40"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeConfirmedSync}
                className="px-4 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f]"
              >
                Confirmar sincronización
              </button>
            </div>
          </div>
        </div>
      )}

      <InformedConsentModal
        open={Boolean(viewingConsentUser)}
        versions={viewingConsentUser?.consentVersions}
        data={
          viewingConsentUser
            ? {
                fullName: viewingConsentUser.fullName,
                documentType: viewingConsentUser.documentType || 'C.C.',
                documentId: viewingConsentUser.documentId || '',
                documentIssuePlace: viewingConsentUser.documentIssuePlace || '',
                birthDate: viewingConsentUser.birthDate || '',
                age: viewingConsentUser.age ?? '',
                email: viewingConsentUser.email,
                phone: viewingConsentUser.phone || '',
                eps: viewingConsentUser.eps || '',
                bloodType: viewingConsentUser.bloodType || '',
                medicalConditions: viewingConsentUser.medicalConditions || '',
                emergencyContactName: viewingConsentUser.emergencyContactName || '',
                emergencyPhone: viewingConsentUser.emergencyPhone || '',
                city: viewingConsentUser.city,
                signatureDataUrl: viewingConsentUser.consentSignatureDataUrl,
                signedDateLabel: viewingConsentUser.consentAcceptedAt
                  ? new Intl.DateTimeFormat('es-CO', {
                      year: 'numeric',
                      month: 'long',
                      day: '2-digit',
                    }).format(new Date(viewingConsentUser.consentAcceptedAt))
                  : undefined,
              }
            : null
        }
        onDeleteVersion={
          canModifyDatabase && viewingConsentUser
            ? async (version) => {
                const res = await tribuApi.adminDeleteConsentVersion(
                  viewingConsentUser.id,
                  version.id
                );
                setViewingConsentUser(res.user);
                onUsersUpdated?.(res.users);
                setStatusMsg(
                  `Versión v${res.deletedVersionNumber} del consentimiento de ${res.user.fullName} eliminada correctamente.`
                );
                setErrorMsg('');
              }
            : undefined
        }
        onClose={() => setViewingConsentUser(null)}
      />

      <EventWhatsappModal
        group={whatsappModalGroup}
        users={users}
        dispatch={whatsappModalGroup ? eventWhatsappDispatches?.[whatsappModalGroup.eventId] : undefined}
        onDispatchesUpdated={(dispatches) => {
          onEventWhatsappDispatchesUpdated?.(dispatches);
        }}
        onClose={() => setWhatsappModalEventId(null)}
      />
    </div>
  );
}
