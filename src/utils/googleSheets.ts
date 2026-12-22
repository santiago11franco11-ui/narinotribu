import type { ExportSheet } from './spreadsheetExport';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export interface SyncedSpreadsheetResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string; code?: number };
  };

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Tu sesión de Google Sheets expiró. Vuelve a conectar con Google Sheets.');
    }
    if (res.status === 403) {
      throw new Error(
        'No tienes permisos de escritura en esa hoja de Google Sheets. Verifica que seas editor o crea una nueva hoja.'
      );
    }
    if (res.status === 404) {
      throw new Error('No se encontró la hoja de Google Sheets. Verifica el enlace o ID ingresado.');
    }
    throw new Error(data?.error?.message || `Error al comunicar con Google Sheets (${res.status}).`);
  }

  return data as T;
}

function escapeSheetTitle(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

export async function createNarinoTribuSpreadsheet(
  accessToken: string,
  sheets: ExportSheet[],
  title = 'Nariño Tribu · Base de Datos'
): Promise<SyncedSpreadsheetResult> {
  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title,
        locale: 'es_CO',
      },
      sheets: sheets.map((s) => ({
        properties: { title: s.name },
      })),
    }),
  });

  const valueData = sheets.map((s) => ({
    range: `${escapeSheetTitle(s.name)}!A1`,
    values: [s.headers, ...s.rows],
  }));

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(created.spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: valueData,
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    spreadsheetTitle: created.properties?.title || title,
  };
}

export async function syncToExistingSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  sheets: ExportSheet[]
): Promise<SyncedSpreadsheetResult> {
  // Always read existing spreadsheet metadata first (avoid hardcoding sheet names)
  const meta = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`,
    accessToken
  );

  const existingTitles = new Set(
    (meta.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t))
  );

  const missingSheets = sheets.filter((s) => !existingTitles.has(s.name));
  if (missingSheets.length > 0) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingSheets.map((s) => ({
            addSheet: {
              properties: { title: s.name },
            },
          })),
        }),
      }
    );
  }

  // Clear existing rows in the 3 target tabs before writing fresh snapshot
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: sheets.map((s) => `${escapeSheetTitle(s.name)}!A:Z`),
      }),
    }
  );

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: sheets.map((s) => ({
          range: `${escapeSheetTitle(s.name)}!A1`,
          values: [s.headers, ...s.rows],
        })),
      }),
    }
  );

  return {
    spreadsheetId: meta.spreadsheetId,
    spreadsheetUrl:
      meta.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`,
    spreadsheetTitle: meta.properties?.title || 'Hoja vinculada de Google Sheets',
  };
}
