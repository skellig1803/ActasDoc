import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Mic,
  Square,
  Pause,
  Play,
  Upload,
  Sparkles,
  Download,
  RotateCcw,
  AlertCircle,
  FileAudio,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { ActaData, AudioRecord } from '../types/acta';
import { createBlankActa } from '../utils/storage';
import { processAudioToActa } from '../utils/api';

interface AudioRecorderModalProps {
  isOpen: boolean;
  onClose: () => void;
  suggestedActaNumero: string;
  defaultLugar: string;
  defaultFacilitador: string;
  defaultSecretario: string;
  onActaGenerated: (newActa: ActaData, audioRecord: AudioRecord) => void;
}

type CaptureMode = 'record' | 'upload';
type RecorderStatus = 'idle' | 'recording' | 'paused' | 'ready' | 'processing' | 'error';

const formatDuration = (totalSeconds: number): string => {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const AudioRecorderModal: React.FC<AudioRecorderModalProps> = ({
  isOpen,
  onClose,
  suggestedActaNumero,
  defaultLugar,
  defaultFacilitador,
  defaultSecretario,
  onActaGenerated,
}) => {
  const [mode, setMode] = useState<CaptureMode>('record');
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioFileName, setAudioFileName] = useState<string>('reunion_maestros.webm');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [processingStep, setProcessingStep] = useState<number>(1);
  const [actaNumero, setActaNumero] = useState<string>(suggestedActaNumero);
  const [lugar, setLugar] = useState<string>(defaultLugar);
  const [isDragging, setIsDragging] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const startTimeStrRef = useRef<string>('');

  // Sync suggested fields when modal opens
  useEffect(() => {
    if (isOpen) {
      setActaNumero(suggestedActaNumero);
      setLugar(defaultLugar);
    }
  }, [isOpen, suggestedActaNumero, defaultLugar]);

  // Cleanup audio URL on change/unmount
  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  // Cleanup media streams if modal closes unexpectedly
  useEffect(() => {
    if (!isOpen) {
      stopHardwareResources();
    }
  }, [isOpen]);

  const stopHardwareResources = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
  };

  const drawWaveform = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      animationFrameRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const barCount = 36;
      const gap = 3;
      const barWidth = (canvas.width - gap * (barCount - 1)) / barCount;
      const step = Math.floor(bufferLength / barCount);

      for (let i = 0; i < barCount; i++) {
        const value = dataArray[i * step] || 0;
        const normalized = value / 255;
        const barHeight = Math.max(4, normalized * (canvas.height - 8));
        const x = i * (barWidth + gap);
        const y = (canvas.height - barHeight) / 2;

        ctx.fillStyle = normalized > 0.55 ? '#d97706' : '#065f46';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 2);
        ctx.fill();
      }
    };

    render();
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(
        'Este navegador no admite grabación directa con micrófono. Puedes usar la pestaña "Subir Archivo de Audio".'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      // Setup live waveform visualizer
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        audioContextRef.current = audioCtx;
        analyserRef.current = analyser;
      }

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const mimeType = preferredTypes.find(t => MediaRecorder.isTypeSupported(t)) || '';

      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 32000, // 32 kbps Opus: ~14 MB/hour, crystal-clear speech
      });

      chunksRef.current = [];
      startTimeStrRef.current = new Date().toTimeString().substring(0, 5);

      recorder.ondataavailable = event => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const ext = finalMime.includes('mp4') ? 'm4a' : finalMime.includes('ogg') ? 'ogg' : 'webm';
        const generatedName = `Sesion_CENEDIS_${new Date().toISOString().split('T')[0]}.${ext}`;

        if (audioUrl) URL.revokeObjectURL(audioUrl);
        const url = URL.createObjectURL(blob);

        setAudioBlob(blob);
        setAudioFileName(generatedName);
        setAudioUrl(url);
        setStatus('ready');
        stopHardwareResources();
      };

      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setElapsedSeconds(0);
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        setElapsedSeconds(prev => prev + 1);
      }, 1000);

      setTimeout(() => drawWaveform(), 60);
    } catch (err: any) {
      stopHardwareResources();
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setErrorMsg(
          'Permiso de micrófono denegado. Habilita el micrófono en tu navegador o sube un archivo de audio grabado.'
        );
      } else if (err.name === 'NotFoundError') {
        setErrorMsg(
          'No se detectó ningún micrófono conectado en este equipo. Puedes subir un archivo de audio desde tu dispositivo.'
        );
      } else {
        setErrorMsg(err.message || 'No se pudo iniciar la grabación de audio.');
      }
    }
  };

  const handlePauseResume = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    if (status === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      setStatus('paused');
    } else if (status === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds(prev => prev + 1);
      }, 1000);
      drawWaveform();
      setStatus('recording');
    }
  };

  const handleStopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopHardwareResources();
    }
  };

  const handleSelectFile = (file: File) => {
    setErrorMsg(null);
    if (!file) return;

    const validExt = /\.(mp3|wav|m4a|ogg|webm|aac|mp4|flac)$/i.test(file.name);
    if (!file.type.startsWith('audio/') && !validExt && file.type !== 'video/webm') {
      setErrorMsg('Formato no admitido. Seleccione un archivo de audio (MP3, WAV, M4A, WebM, OGG).');
      return;
    }

    if (file.size > 100 * 1024 * 1024) {
      setErrorMsg('El archivo supera el límite de 100 MB.');
      return;
    }

    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const url = URL.createObjectURL(file);

    // Inspect duration via temporary Audio element
    const tempAudio = new Audio(url);
    tempAudio.onloadedmetadata = () => {
      if (Number.isFinite(tempAudio.duration)) {
        setElapsedSeconds(Math.round(tempAudio.duration));
      }
    };

    setAudioBlob(file);
    setAudioFileName(file.name);
    setAudioUrl(url);
    setStatus('ready');
  };

  const handleReset = () => {
    stopHardwareResources();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    setElapsedSeconds(0);
    setErrorMsg(null);
    setStatus('idle');
  };

  const handleDownloadLocalBackup = () => {
    if (!audioBlob || !audioUrl) return;
    const a = document.createElement('a');
    a.href = audioUrl;
    a.download = audioFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleProcessAudio = async () => {
    if (!audioBlob) return;

    setStatus('processing');
    setErrorMsg(null);
    setProcessingStep(1);

    const stepTimer = window.setTimeout(() => {
      setProcessingStep(2);
    }, 4500);

    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const baseBlankActa = createBlankActa(actaNumero || suggestedActaNumero);
      baseBlankActa.fecha = todayStr;
      baseBlankActa.lugar = lugar || defaultLugar;

      const { audioRecord, generatedFields } = await processAudioToActa({
        audioBlob,
        fileName: audioFileName,
        durationSeconds: elapsedSeconds,
        actaId: baseBlankActa.id,
        actaNumero: baseBlankActa.actaNumero,
        fecha: todayStr,
        lugar: baseBlankActa.lugar,
      });

      clearTimeout(stepTimer);

      // Build brand-new blank Acta populated strictly with structured fields (no raw transcript)
      const facilitador = generatedFields.facilitador?.trim() || defaultFacilitador;
      const secretario = generatedFields.secretario?.trim() || defaultSecretario;

      const mappedTemas =
        Array.isArray(generatedFields.temas) && generatedFields.temas.length > 0
          ? generatedFields.temas.map((t, idx) => ({
              id: `tema-${Date.now()}-${idx + 1}`,
              numero: idx + 1,
              tema: t.tema || '',
              traidoPor: t.traidoPor || '',
              tipo: (['informe', 'exploracion', 'decision'].includes(t.tipo)
                ? t.tipo
                : 'informe') as 'informe' | 'exploracion' | 'decision',
              desarrollo: t.desarrollo || '',
              resolucion: t.resolucion || '',
            }))
          : baseBlankActa.temas;

      const mappedTareas = Array.isArray(generatedFields.tareas)
        ? generatedFields.tareas.map((task, idx) => ({
            id: `tarea-${Date.now()}-${idx + 1}`,
            numero: idx + 1,
            accion: task.accion || '',
            responsable: task.responsable || '',
            fechaLimite: task.fechaLimite || '',
            estado: (['pendiente', 'en_progreso', 'cumplida'].includes(task.estado)
              ? task.estado
              : 'pendiente') as 'pendiente' | 'en_progreso' | 'cumplida',
            temaRelacionadoTitulo: task.temaRelacionadoTitulo || '',
          }))
        : [];

      const newActa: ActaData = {
        ...baseBlankActa,
        horaInicio: generatedFields.horaInicio || startTimeStrRef.current || baseBlankActa.horaInicio,
        horaFin: generatedFields.horaFin || new Date().toTimeString().substring(0, 5),
        lugar: generatedFields.lugar?.trim() || baseBlankActa.lugar,
        facilitador,
        secretario,
        ausentes: Array.isArray(generatedFields.ausentes) ? generatedFields.ausentes : [],
        ausentesNotas: generatedFields.ausentesNotas || '',
        invitados: generatedFields.invitados || '',
        apertura: {
          checkIn: generatedFields.apertura?.checkIn || '',
          informesAvisosBreves: generatedFields.apertura?.informesAvisosBreves || '',
          compromisosAnteriores: generatedFields.apertura?.compromisosAnteriores || '',
        },
        temas: mappedTemas,
        tareas: mappedTareas,
        cierre: {
          proximaReunionFecha: generatedFields.cierre?.proximaReunionFecha || '',
          proximaReunionHora: generatedFields.cierre?.proximaReunionHora || '',
          proximaReunionLugar: generatedFields.cierre?.proximaReunionLugar || baseBlankActa.lugar,
          checkOut: generatedFields.cierre?.checkOut || '',
        },
        firmas: {
          facilitadorNombre: facilitador,
          secretarioNombre: secretario,
        },
        sourceAudioId: audioRecord.id,
        estado: 'borrador',
      };

      onActaGenerated(newActa, audioRecord);
      handleReset();
      onClose();
    } catch (err: any) {
      clearTimeout(stepTimer);
      setStatus('error');
      setErrorMsg(
        err.message ||
          'Ocurrió un error al procesar el audio. Tu grabación sigue intacta para que puedas reintentar o descargarla.'
      );
    }
  };

  if (!isOpen) return null;

  const isActiveRecording = status === 'recording' || status === 'paused';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl flex flex-col max-h-[92vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-50 rounded-xl text-emerald-800">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Grabar o Subir Audio de la Sesión
              </h3>
              <p className="text-xs text-slate-500">
                Convierte la reunión grabada en un acta nueva lista para revisar y editar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!isActiveRecording && status !== 'processing') {
                handleReset();
                onClose();
              }
            }}
            disabled={isActiveRecording || status === 'processing'}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-30 transition-colors cursor-pointer"
            title={
              isActiveRecording
                ? 'Detén la grabación antes de cerrar'
                : 'Cerrar ventana'
            }
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Segmented Control */}
        {(status === 'idle' || (status === 'ready' && !isActiveRecording)) && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mt-4 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                if (status === 'ready') handleReset();
                setMode('record');
              }}
              className={`py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                mode === 'record'
                  ? 'bg-white text-emerald-950 shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mic className="h-3.5 w-3.5 text-emerald-700" />
              Grabar en Vivo
            </button>
            <button
              type="button"
              onClick={() => {
                if (status === 'ready') handleReset();
                setMode('upload');
              }}
              className={`py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                mode === 'upload'
                  ? 'bg-white text-emerald-950 shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="h-3.5 w-3.5 text-emerald-700" />
              Subir Archivo de Audio
            </button>
          </div>
        )}

        {/* Error Alert */}
        {errorMsg && (
          <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <p className="font-semibold">{errorMsg}</p>
              {audioBlob && status === 'error' && (
                <p className="text-[11px] text-rose-700">
                  Puedes descargar la copia local del audio o pulsar "Reintentar Generación".
                </p>
              )}
            </div>
          </div>
        )}

        {/* Mode: Live Recording */}
        {mode === 'record' && (status === 'idle' || status === 'recording' || status === 'paused') && (
          <div className="mt-5 p-6 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col items-center text-center space-y-4">
            {/* Status header */}
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              {status === 'recording' && (
                <span className="h-2.5 w-2.5 rounded-full bg-rose-600 animate-pulse" />
              )}
              <span>
                {status === 'idle'
                  ? 'Listo para capturar el audio de la reunión'
                  : status === 'recording'
                  ? 'Grabando sesión de Facultad de Maestros...'
                  : 'Grabación en pausa'}
              </span>
            </div>

            {/* Elapsed Timer */}
            <div className="text-3xl font-mono font-bold tracking-tight text-slate-900 tabular-nums">
              {formatDuration(elapsedSeconds)}
            </div>

            {/* Live Waveform Canvas */}
            <div className="w-full h-16 bg-white rounded-xl border border-slate-200 flex items-center justify-center px-4 overflow-hidden">
              {status === 'idle' ? (
                <span className="text-xs text-slate-400">
                  El nivel de voz aparecerá aquí al iniciar la grabación
                </span>
              ) : (
                <canvas ref={canvasRef} width={440} height={56} className="w-full h-14" />
              )}
            </div>

            {/* Controls */}
            <div className="flex items-center gap-3 pt-1">
              {status === 'idle' ? (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  className="flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                >
                  <Mic className="h-4 w-4" />
                  Iniciar Grabación
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handlePauseResume}
                    className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {status === 'paused' ? (
                      <>
                        <Play className="h-4 w-4" />
                        Reanudar
                      </>
                    ) : (
                      <>
                        <Pause className="h-4 w-4" />
                        Pausar
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Finalizar Grabación
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Mode: Upload Audio File */}
        {mode === 'upload' && status === 'idle' && (
          <div
            onDragOver={e => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={e => {
              e.preventDefault();
              setIsDragging(false);
              const droppedFile = e.dataTransfer.files?.[0];
              if (droppedFile) handleSelectFile(droppedFile);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`mt-5 p-8 rounded-2xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center text-center space-y-2.5 ${
              isDragging
                ? 'border-emerald-600 bg-emerald-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-emerald-500 hover:bg-emerald-50/30'
            }`}
          >
            <div className="p-3 rounded-xl bg-white border border-slate-200 text-emerald-700 shadow-2xs">
              <FileAudio className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">
                Haz clic para seleccionar o arrastra un archivo de audio
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Formatos compatibles: MP3, WAV, M4A, WebM, OGG · Máximo 100 MB
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac"
              onChange={e => {
                const selected = e.target.files?.[0];
                if (selected) handleSelectFile(selected);
              }}
              className="hidden"
            />
          </div>
        )}

        {/* Ready / Error with Audio Preview & Acta Metadata */}
        {(status === 'ready' || status === 'error') && audioUrl && audioBlob && (
          <div className="mt-5 space-y-4">
            <div className="p-4 rounded-xl border border-emerald-900/15 bg-emerald-50/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{audioFileName}</p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    Duración: {formatDuration(elapsedSeconds)} · Tamaño: {formatFileSize(audioBlob.size)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadLocalBackup}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                    title="Guardar copia del audio en tu equipo antes de procesar"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Respaldar
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:text-rose-700 rounded-lg transition-colors cursor-pointer"
                    title="Descartar y grabar o subir otro audio"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Cambiar
                  </button>
                </div>
              </div>

              <audio controls src={audioUrl} className="w-full h-9" />
            </div>

            {/* New Acta Base Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  N° de la Nueva Acta
                </label>
                <input
                  type="text"
                  value={actaNumero}
                  onChange={e => setActaNumero(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Lugar predeterminado
                </label>
                <input
                  type="text"
                  value={lugar}
                  onChange={e => setLugar(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              Se generará un <strong>acta nueva en blanco</strong> adaptada al formato oficial de CENEDIS LunaSol sin conservar la transcripción literal, y después podrás editarla y decidir si eliminas el audio o lo conservas 30 días.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  handleReset();
                  onClose();
                }}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleProcessAudio}
                className="flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-xl transition-colors shadow-sm cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4 text-amber-300" />
                {status === 'error' ? 'Reintentar Generación' : 'Convertir Audio y Generar Nueva Acta'}
              </button>
            </div>
          </div>
        )}

        {/* Processing State */}
        {status === 'processing' && (
          <div className="mt-5 p-8 rounded-2xl border border-emerald-900/15 bg-emerald-50/30 flex flex-col items-center text-center space-y-4">
            <Loader2 className="h-9 w-9 text-emerald-700 animate-spin" />
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-slate-900">
                {processingStep === 1
                  ? 'Paso 1 de 2 · Transcribiendo el audio de la sesión...'
                  : 'Paso 2 de 2 · Adaptando temas, resoluciones y tareas al formato del acta...'}
              </h4>
              <p className="text-xs text-slate-500 max-w-sm">
                Esto puede tomar unos segundos dependiendo de la duración de la reunión. Por favor no cierres esta ventana.
              </p>
            </div>

            <div className="w-full max-w-xs space-y-2 text-left text-xs pt-2">
              <div className="flex items-center gap-2">
                {processingStep > 1 ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 text-emerald-700 animate-spin shrink-0" />
                )}
                <span className={processingStep > 1 ? 'text-emerald-900 font-medium' : 'text-slate-700 font-semibold'}>
                  Transcripción de voces y acuerdos
                </span>
              </div>
              <div className="flex items-center gap-2">
                {processingStep === 2 ? (
                  <Loader2 className="h-3.5 w-3.5 text-emerald-700 animate-spin shrink-0" />
                ) : (
                  <span className="h-3.5 w-3.5 rounded-full border border-slate-300 shrink-0" />
                )}
                <span className={processingStep === 2 ? 'text-slate-900 font-semibold' : 'text-slate-400'}>
                  Estructuración en nueva acta CENEDIS LunaSol
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
