import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';

export interface ServerAudioRecord {
  id: string;
  actaId: string;
  actaNumero: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  durationSeconds: number;
  sizeBytes: number;
  createdAt: string;
  expiresAt: string;
  status: 'pending_review' | 'retained_30d';
}

export interface RosterEntry {
  id: string;
  nombre: string;
  areaCargo: string;
}

export interface StructuredActaOutput {
  horaInicio: string;
  horaFin: string;
  lugar: string;
  facilitador: string;
  secretario: string;
  ausentes: string[];
  ausentesNotas: string;
  invitados: string;
  apertura: {
    checkIn: string;
    informesAvisosBreves: string;
    compromisosAnteriores: string;
  };
  temas: Array<{
    tema: string;
    traidoPor: string;
    tipo: 'informe' | 'exploracion' | 'decision';
    desarrollo: string;
    resolucion: string;
  }>;
  tareas: Array<{
    accion: string;
    responsable: string;
    fechaLimite: string;
    estado: 'pendiente' | 'en_progreso' | 'cumplida';
    temaRelacionadoTitulo: string;
  }>;
  cierre: {
    proximaReunionFecha: string;
    proximaReunionHora: string;
    proximaReunionLugar: string;
    checkOut: string;
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const AUDIO_DIR = path.join(DATA_DIR, 'audios');
const AUDIO_INDEX_FILE = path.join(DATA_DIR, 'cenedis_audios_index.json');
export const RETENTION_DAYS = 30;

export function ensureAudioDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
}

function readAudioIndex(): ServerAudioRecord[] {
  ensureAudioDirs();
  try {
    if (fs.existsSync(AUDIO_INDEX_FILE)) {
      const raw = fs.readFileSync(AUDIO_INDEX_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    console.error('Error reading audio index:', err);
  }
  return [];
}

function writeAudioIndex(records: ServerAudioRecord[]): void {
  ensureAudioDirs();
  fs.writeFileSync(AUDIO_INDEX_FILE, JSON.stringify(records, null, 2), 'utf-8');
}

export function purgeExpiredAudios(): { kept: ServerAudioRecord[]; removedIds: string[] } {
  const records = readAudioIndex();
  const now = Date.now();
  const kept: ServerAudioRecord[] = [];
  const removedIds: string[] = [];

  for (const rec of records) {
    const filePath = path.join(AUDIO_DIR, rec.fileName);
    const expiresMs = new Date(rec.expiresAt).getTime();
    const isExpired = Number.isFinite(expiresMs) && expiresMs <= now;
    const fileMissing = !fs.existsSync(filePath);

    if (isExpired || fileMissing) {
      removedIds.push(rec.id);
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch (e) {
          console.warn(`Could not delete expired audio file ${rec.fileName}:`, e);
        }
      }
    } else {
      kept.push(rec);
    }
  }

  if (removedIds.length > 0) {
    writeAudioIndex(kept);
  }

  kept.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return { kept, removedIds };
}

export function listActiveAudios(): { audios: ServerAudioRecord[]; purgedIds: string[] } {
  const { kept, removedIds } = purgeExpiredAudios();
  return { audios: kept, purgedIds: removedIds };
}

export function getAudioRecord(id: string): ServerAudioRecord | null {
  const { kept } = purgeExpiredAudios();
  return kept.find(r => r.id === id) || null;
}

export function saveNewAudioRecord(record: ServerAudioRecord): void {
  const { kept } = purgeExpiredAudios();
  const updated = [record, ...kept.filter(r => r.id !== record.id)];
  writeAudioIndex(updated);
}

export function updateAudioRetention(
  id: string,
  updates: Partial<Pick<ServerAudioRecord, 'status' | 'actaId' | 'actaNumero'>>
): ServerAudioRecord | null {
  const { kept } = purgeExpiredAudios();
  const idx = kept.findIndex(r => r.id === id);
  if (idx === -1) return null;

  const current = kept[idx];
  const createdMs = new Date(current.createdAt).getTime() || Date.now();
  const expiresAt = new Date(createdMs + RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const updated: ServerAudioRecord = {
    ...current,
    ...updates,
    expiresAt,
  };

  kept[idx] = updated;
  writeAudioIndex(kept);
  return updated;
}

export function deleteAudioRecord(id: string): boolean {
  const records = readAudioIndex();
  const target = records.find(r => r.id === id);
  if (!target) return false;

  const filePath = path.join(AUDIO_DIR, target.fileName);
  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      console.error('Failed to delete audio file:', err);
    }
  }

  const remaining = records.filter(r => r.id !== id);
  writeAudioIndex(remaining);
  return true;
}

export function deleteMultipleAudioRecords(ids: string[]): string[] {
  const deleted: string[] = [];
  for (const id of ids) {
    if (deleteAudioRecord(id)) {
      deleted.push(id);
    }
  }
  return deleted;
}

function normalizeAudioMimeType(rawMime: string, fileName: string): string {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (base === 'video/webm') return 'audio/webm';
  if (base.startsWith('audio/')) return base;

  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.mp3':
      return 'audio/mp3';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
    case '.mp4':
      return 'audio/mp4';
    case '.ogg':
      return 'audio/ogg';
    case '.aac':
      return 'audio/aac';
    case '.flac':
      return 'audio/flac';
    default:
      return 'audio/webm';
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY en el servidor para transcribir y procesar el audio.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function transcribeAndStructureAudio(params: {
  filePath: string;
  mimeType: string;
  originalName: string;
  roster: RosterEntry[];
  todayDate: string;
  defaultLugar: string;
}): Promise<StructuredActaOutput> {
  const ai = getGeminiClient();
  const cleanMime = normalizeAudioMimeType(params.mimeType, params.originalName);
  const fileStat = fs.statSync(params.filePath);
  const maxInlineBytes = 18 * 1024 * 1024; // 18 MB

  let transcript = '';
  let uploadedFileName: string | undefined;

  try {
    let audioPart: any;

    if (fileStat.size <= maxInlineBytes) {
      const base64Audio = fs.readFileSync(params.filePath).toString('base64');
      audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: base64Audio,
        },
      };
    } else {
      const uploaded = await ai.files.upload({
        file: params.filePath,
        config: { mimeType: cleanMime },
      });
      uploadedFileName = uploaded.name;
      audioPart = {
        fileData: {
          fileUri: uploaded.uri,
          mimeType: uploaded.mimeType || cleanMime,
        },
      };
    }

    // Step 1: Transcription using gemini-3.5-transcribe
    const transcribeRes = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          audioPart,
          {
            text: 'Transcribe con precisión en español el audio completo de esta reunión de maestros. Conserva nombres propios, temas discutidos, argumentos, decisiones, fechas y tareas asignadas.',
          },
        ],
      },
    });

    transcript = (transcribeRes.text ?? '').trim();
  } finally {
    if (uploadedFileName) {
      try {
        await ai.files.delete({ name: uploadedFileName });
      } catch (cleanupErr) {
        console.warn('Error cleaning up remote Gemini file:', cleanupErr);
      }
    }
  }

  if (!transcript) {
    throw new Error(
      'No se pudo detectar habla clara en el audio. Verifica el micrófono o intenta con otro archivo.'
    );
  }

  // Step 2: Structure into CENEDIS LunaSol meeting minutes schema using gemini-4-hydrogen
  // Note: transcript remains only in local memory and is discarded after this step.
  const rosterText = params.roster
    .map(r => `- ${r.nombre} (${r.areaCargo})`)
    .join('\n');

  const systemInstruction = `Eres un secretario pedagógico experto de la institución educativa CENEDIS LunaSol.
Tu tarea es analizar la transcripción de una reunión de la Facultad de Maestros o Representantes y adaptarla con fidelidad al formato oficial del acta institucional en español.

Reglas estrictas:
1. Identifica a los participantes comparándolos con la nómina oficial de docentes cuando coincidan:
${rosterText}
2. Para "ausentes", incluye únicamente los nombres exactos de la nómina si en la reunión se menciona explícitamente quién faltó; si no se menciona a nadie ausente, devuelve una lista vacía [].
3. Clasifica cada tema de la agenda según su naturaleza:
   - "informe": Comunicación unidireccional o aviso informativo que no requiere debate.
   - "exploracion": Lluvia de ideas, recolección de perspectivas, análisis o diagnóstico abierto.
   - "decision": Propuesta concreta que requiere acuerdo, consentimiento o aprobación.
4. En "desarrollo", redacta en tercera persona un resumen claro, ordenado y fiel de lo conversado sobre ese tema.
5. En "resolucion", indica el acuerdo, conclusión o decisión tomada (si fue solo informativo sin acuerdo nuevo, indícalo brevemente).
6. En "tareas", extrae todo compromiso o acción concreta con su "responsable" y "fechaLimite" en formato YYYY-MM-DD (tomando como referencia la fecha actual: ${params.todayDate}; si no se menciona fecha límite, deja "").
7. No inventes información que no esté respaldada por el audio. Si algún campo menor (como horaFin o invitados) no se menciona, deja cadena vacía "".`;

  const structureRes = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Fecha de la reunión: ${params.todayDate}\nLugar por defecto si no se menciona otro: ${params.defaultLugar}\n\nTranscripción de la reunión:\n${transcript}`,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          horaInicio: { type: Type.STRING, description: 'Hora de inicio en formato HH:MM o vacío' },
          horaFin: { type: Type.STRING, description: 'Hora de fin en formato HH:MM o vacío' },
          lugar: { type: Type.STRING, description: 'Lugar donde se realizó la reunión' },
          facilitador: { type: Type.STRING, description: 'Nombre del facilitador/a de la reunión' },
          secretario: { type: Type.STRING, description: 'Nombre del secretario/a que toma el acta' },
          ausentes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Nombres de docentes de la nómina que faltaron a la reunión',
          },
          ausentesNotas: { type: Type.STRING, description: 'Justificación de ausencias si se menciona' },
          invitados: { type: Type.STRING, description: 'Invitados especiales presentes si se mencionan' },
          apertura: {
            type: Type.OBJECT,
            properties: {
              checkIn: { type: Type.STRING, description: 'Resumen de ronda inicial o check-in' },
              informesAvisosBreves: { type: Type.STRING, description: 'Avisos breves iniciales sin debate' },
              compromisosAnteriores: { type: Type.STRING, description: 'Revisión de tareas de la reunión pasada' },
            },
            required: ['checkIn', 'informesAvisosBreves', 'compromisosAnteriores'],
          },
          temas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                tema: { type: Type.STRING, description: 'Título conciso del tema o asunto' },
                traidoPor: { type: Type.STRING, description: 'Persona o área que trajo el tema' },
                tipo: {
                  type: Type.STRING,
                  enum: ['informe', 'exploracion', 'decision'],
                  description: 'Tipo de tema tratado',
                },
                desarrollo: { type: Type.STRING, description: 'Registro claro de lo conversado' },
                resolucion: { type: Type.STRING, description: 'Resolución, decisión o acuerdo alcanzado' },
              },
              required: ['tema', 'traidoPor', 'tipo', 'desarrollo', 'resolucion'],
            },
          },
          tareas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                accion: { type: Type.STRING, description: 'Tarea o acción concreta asignada' },
                responsable: { type: Type.STRING, description: 'Persona o comisión responsable' },
                fechaLimite: { type: Type.STRING, description: 'Fecha límite YYYY-MM-DD o vacío' },
                estado: {
                  type: Type.STRING,
                  enum: ['pendiente', 'en_progreso', 'cumplida'],
                },
                temaRelacionadoTitulo: { type: Type.STRING, description: 'Tema del que deriva la tarea' },
              },
              required: ['accion', 'responsable', 'fechaLimite', 'estado', 'temaRelacionadoTitulo'],
            },
          },
          cierre: {
            type: Type.OBJECT,
            properties: {
              proximaReunionFecha: { type: Type.STRING, description: 'Fecha YYYY-MM-DD o vacío' },
              proximaReunionHora: { type: Type.STRING, description: 'Hora HH:MM o vacío' },
              proximaReunionLugar: { type: Type.STRING, description: 'Lugar acordado o vacío' },
              checkOut: { type: Type.STRING, description: 'Resumen de ronda de cierre' },
            },
            required: ['proximaReunionFecha', 'proximaReunionHora', 'proximaReunionLugar', 'checkOut'],
          },
        },
        required: [
          'horaInicio',
          'horaFin',
          'lugar',
          'facilitador',
          'secretario',
          'ausentes',
          'ausentesNotas',
          'invitados',
          'apertura',
          'temas',
          'tareas',
          'cierre',
        ],
      },
    },
  });

  const rawJson = (structureRes.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson) as StructuredActaOutput;
  return parsed;
}
