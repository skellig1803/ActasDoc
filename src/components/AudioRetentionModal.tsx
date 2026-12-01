import React, { useState } from 'react';
import { Trash2, Clock, CheckCircle2, X, AlertCircle, Volume2 } from 'lucide-react';
import { AudioRecord } from '../types/acta';
import { getAudioStreamUrl } from '../utils/api';

interface AudioRetentionModalProps {
  isOpen: boolean;
  onClose: () => void;
  audioRecord: AudioRecord | null;
  actaNumero: string;
  onDeleteAudioNow: (audioId: string) => Promise<void>;
  onKeepAudio30Days: (audioId: string) => Promise<void>;
}

export const AudioRetentionModal: React.FC<AudioRetentionModalProps> = ({
  isOpen,
  onClose,
  audioRecord,
  actaNumero,
  onDeleteAudioNow,
  onKeepAudio30Days,
}) => {
  const [submitting, setSubmitting] = useState<'delete' | 'keep' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !audioRecord) return null;

  const expiresDateFormatted = new Date(audioRecord.expiresAt).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const handleDelete = async () => {
    setSubmitting('delete');
    setError(null);
    try {
      await onDeleteAudioNow(audioRecord.id);
      onClose();
    } catch (err: any) {
      setError(err.message || 'No se pudo eliminar el audio.');
    } finally {
      setSubmitting(null);
    }
  };

  const handleKeep = async () => {
    setSubmitting('keep');
    setError(null);
    try {
      await onKeepAudio30Days(audioRecord.id);
      onClose();
    } catch (err: any) {
      setError(err.message || 'No se pudo conservar el audio.');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-50 rounded-xl text-emerald-800">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Revisión Finalizada · ¿Qué deseas hacer con el audio?
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Acta N° {actaNumero || 'S/N'} · {audioRecord.originalName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting !== null}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Audio preview */}
        <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <Volume2 className="h-4 w-4 text-emerald-700" />
            <span>Grabación asociada a esta acta</span>
          </div>
          <audio
            controls
            src={getAudioStreamUrl(audioRecord.id)}
            className="w-full h-9"
          />
        </div>

        {error && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Two explicit decision cards */}
        <div className="mt-5 grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={handleKeep}
            disabled={submitting !== null}
            className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50 text-left transition-all flex items-start gap-3 cursor-pointer disabled:opacity-50"
          >
            <div className="p-2 bg-white border border-emerald-200 rounded-lg text-emerald-700 shrink-0">
              <Clock className="h-4 w-4" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-950">
                  {submitting === 'keep'
                    ? 'Guardando por 30 días...'
                    : 'Conservar audio por 30 días'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                El audio permanecerá disponible hasta el <strong>{expiresDateFormatted}</strong> para consultas posteriores y se eliminará automáticamente al cumplir los 30 días. También podrás eliminarlo manualmente antes desde el gestor de audios.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleDelete}
            disabled={submitting !== null}
            className="p-4 rounded-xl border border-rose-200 bg-rose-50/30 hover:bg-rose-50 text-left transition-all flex items-start gap-3 cursor-pointer disabled:opacity-50"
          >
            <div className="p-2 bg-white border border-rose-200 rounded-lg text-rose-600 shrink-0">
              <Trash2 className="h-4 w-4" />
            </div>
            <div className="flex-1">
              <span className="text-xs font-bold text-rose-900 block">
                {submitting === 'delete'
                  ? 'Eliminando audio...'
                  : 'Eliminar el audio ahora'}
              </span>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                Elimina inmediatamente el archivo de audio del servidor para liberar espacio y resguardar la privacidad, conservando únicamente el acta estructurada.
              </p>
            </div>
          </button>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting !== null}
            className="px-4 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Decidir más tarde
          </button>
        </div>
      </div>
    </div>
  );
};
