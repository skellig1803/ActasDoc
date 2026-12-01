import React, { useState, useEffect } from 'react';
import {
  X,
  Trash2,
  FileAudio,
  Download,
  AlertCircle,
  CheckCircle2,
  Clock,
  Check,
} from 'lucide-react';
import { AudioRecord } from '../types/acta';
import {
  fetchAudiosList,
  getAudioStreamUrl,
  deleteAudioById,
  bulkDeleteAudios,
} from '../utils/api';

interface AudioLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAudiosChanged: (audios: AudioRecord[]) => void;
}

const formatDuration = (totalSeconds: number): string => {
  if (!totalSeconds) return '00:00';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
};

const formatSize = (bytes: number): string => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getDaysRemaining = (expiresAtIso: string): number => {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
};

export const AudioLibraryModal: React.FC<AudioLibraryModalProps> = ({
  isOpen,
  onClose,
  onAudiosChanged,
}) => {
  const [audios, setAudios] = useState<AudioRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setConfirmDeleteId(null);
      setConfirmBulkDelete(false);
      setSelectedIds([]);

      const list = await fetchAudiosList();
      if (mounted) {
        setAudios(list);
        onAudiosChanged(list);
        setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === audios.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(audios.map(a => a.id));
    }
  };

  const handleDeleteSingle = async (id: string) => {
    setDeleting(true);
    setError(null);
    try {
      const updated = await deleteAudioById(id);
      setAudios(updated);
      onAudiosChanged(updated);
      setSelectedIds(prev => prev.filter(item => item !== id));
      setConfirmDeleteId(null);
      setNotice('Audio eliminado permanentemente.');
      setTimeout(() => setNotice(null), 3000);
    } catch (err: any) {
      setError(err.message || 'No se pudo eliminar el audio.');
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkDeleteConfirm = async () => {
    if (selectedIds.length === 0) return;
    setDeleting(true);
    setError(null);
    try {
      const updated = await bulkDeleteAudios(selectedIds);
      setAudios(updated);
      onAudiosChanged(updated);
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      setNotice('Audios seleccionados eliminados.');
      setTimeout(() => setNotice(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Error al eliminar los audios seleccionados.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-50 rounded-xl text-emerald-800">
              <FileAudio className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Audios de Sesiones Guardados
              </h3>
              <p className="text-xs text-slate-500">
                Los audios conservados se eliminan automáticamente tras 30 días o puedes borrarlos en cualquier momento
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Notices */}
        {error && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 shrink-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2 shrink-0">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
        )}

        {/* Toolbar */}
        {audios.length > 0 && (
          <div className="mt-4 flex items-center justify-between gap-3 px-2 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs shrink-0 flex-wrap">
            <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={selectedIds.length === audios.length && audios.length > 0}
                onChange={toggleSelectAll}
                className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700 h-3.5 w-3.5"
              />
              <span>
                Seleccionar todos ({audios.length})
              </span>
            </label>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2">
                {!confirmBulkDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar seleccionados ({selectedIds.length})
                  </button>
                ) : (
                  <div className="flex items-center gap-2 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                    <span className="text-[11px] font-semibold text-rose-900">
                      ¿Borrar {selectedIds.length} audio{selectedIds.length > 1 ? 's' : ''}?
                    </span>
                    <button
                      type="button"
                      onClick={handleBulkDeleteConfirm}
                      disabled={deleting}
                      className="px-2.5 py-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-50"
                    >
                      Sí, eliminar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(false)}
                      className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* List */}
        <div className="mt-4 flex-1 overflow-y-auto space-y-3 pr-1">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Cargando audios disponibles...
            </div>
          ) : audios.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl space-y-1.5">
              <FileAudio className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-xs font-medium text-slate-600">
                No hay audios almacenados en este momento.
              </p>
              <p className="text-[11px] text-slate-400">
                Cuando grabes una sesión y elijas conservar el audio por 30 días, aparecerá aquí.
              </p>
            </div>
          ) : (
            audios.map(audio => {
              const daysLeft = getDaysRemaining(audio.expiresAt);
              const createdStr = new Date(audio.createdAt).toLocaleDateString('es-ES');
              const expiresStr = new Date(audio.expiresAt).toLocaleDateString('es-ES');
              const isSelected = selectedIds.includes(audio.id);
              const isConfirmingThis = confirmDeleteId === audio.id;

              return (
                <div
                  key={audio.id}
                  className={`p-4 rounded-xl border transition-all space-y-3 ${
                    isSelected
                      ? 'border-emerald-400 bg-emerald-50/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(audio.id)}
                        className="mt-1 rounded border-slate-300 text-emerald-800 focus:ring-emerald-700 h-3.5 w-3.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900">
                            {audio.actaNumero ? `Acta N° ${audio.actaNumero}` : 'Grabación de Sesión'}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs text-slate-600 truncate max-w-xs">
                            {audio.originalName}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1 font-mono tabular-nums flex-wrap">
                          <span>Grabado: {createdStr}</span>
                          <span>·</span>
                          <span>Duración: {formatDuration(audio.durationSeconds)}</span>
                          <span>·</span>
                          <span>{formatSize(audio.sizeBytes)}</span>
                          <span>·</span>
                          <span
                            className={`inline-flex items-center gap-1 font-sans font-medium ${
                              daysLeft <= 5 ? 'text-amber-700' : 'text-emerald-800'
                            }`}
                          >
                            <Clock className="h-3 w-3" />
                            Expira en {daysLeft} día{daysLeft === 1 ? '' : 's'} ({expiresStr})
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <a
                        href={getAudioStreamUrl(audio.id)}
                        download={audio.originalName}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
                        title="Descargar archivo de audio"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Descargar
                      </a>

                      {!isConfirmingThis ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(audio.id)}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar este audio permanentemente"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Eliminar
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200">
                          <button
                            type="button"
                            onClick={() => handleDeleteSingle(audio.id)}
                            disabled={deleting}
                            className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-0.5 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Audio Player */}
                  <audio
                    controls
                    preload="none"
                    src={getAudioStreamUrl(audio.id)}
                    className="w-full h-9"
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <span>Retención automática máxima: 30 días calendario</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
