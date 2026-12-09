import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  ImageUp,
  Loader2,
  QrCode,
  RefreshCw,
  ScanLine,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

type ScanMode = 'camera' | 'upload';

export function extractTrackingCode(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  // Match /track/<CODE> in full URLs or relative paths
  const trackPathMatch = trimmed.match(/\/track\/([^/?#]+)/i);
  if (trackPathMatch?.[1]) {
    try {
      return decodeURIComponent(trackPathMatch[1]).trim();
    } catch {
      return trackPathMatch[1].trim();
    }
  }

  // Try parsing as URL with query params (e.g. ?code=CASE-2026-0001)
  try {
    const parsed = new URL(trimmed);
    const paramCode =
      parsed.searchParams.get('code') ||
      parsed.searchParams.get('tracking_code') ||
      parsed.searchParams.get('tracking');
    if (paramCode?.trim()) {
      return paramCode.trim();
    }
  } catch {
    // Not a full URL — treat as plain text
  }

  return trimmed;
}

export function QrScannerModal({
  onClose,
  onDecoded,
}: {
  onClose: () => void;
  onDecoded: (trackingCode: string) => void;
}) {
  const reactId = useId().replace(/:/g, '');
  const cameraContainerId = `qr-camera-${reactId}`;
  const fileContainerId = `qr-file-${reactId}`;

  const [mode, setMode] = useState<ScanMode>('camera');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [retrySeed, setRetrySeed] = useState(0);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isRunningRef = useRef(false);
  const handledRef = useRef(false);

  const stopCamera = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    try {
      if (isRunningRef.current) {
        isRunningRef.current = false;
        await scanner.stop();
      }
    } catch {
      // Ignore stop errors if camera was never started or already stopped
    }
    try {
      scanner.clear();
    } catch {
      // Ignore clear errors
    }
  }, []);

  const handleSuccess = useCallback(
    async (decodedText: string) => {
      if (handledRef.current) return;
      const code = extractTrackingCode(decodedText);
      if (!code) return;
      handledRef.current = true;
      await stopCamera();
      onDecoded(code);
    },
    [onDecoded, stopCamera]
  );

  useEffect(() => {
    if (mode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    handledRef.current = false;
    setCameraState('starting');
    setCameraError(null);

    const startCamera = async () => {
      // Wait a tick so the container div is mounted in the DOM
      await new Promise((r) => setTimeout(r, 60));
      if (cancelled) return;

      const el = document.getElementById(cameraContainerId);
      if (!el) return;

      try {
        const scanner = new Html5Qrcode(cameraContainerId, { verbose: false });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 230, height: 230 },
            aspectRatio: 1,
          },
          (decodedText) => {
            void handleSuccess(decodedText);
          },
          () => {
            // Per-frame scan misses are expected; ignore silently
          }
        );

        if (cancelled) {
          isRunningRef.current = true;
          await stopCamera();
          return;
        }

        isRunningRef.current = true;
        setCameraState('active');
      } catch (err) {
        if (cancelled) return;
        isRunningRef.current = false;
        setCameraState('error');

        const rawMsg = err instanceof Error ? err.message : String(err || '');
        if (/NotAllowedError|Permission|denied/i.test(rawMsg)) {
          setCameraError(
            'ไม่ได้รับอนุญาตให้เข้าถึงกล้อง กรุณาอนุญาตสิทธิ์กล้องในเบราว์เซอร์ หรือสลับไปใช้โหมด "อัปโหลดรูป QR Code"'
          );
        } else if (/NotFoundError|DevicesNotFound|no camera/i.test(rawMsg)) {
          setCameraError(
            'ไม่พบกล้องบนอุปกรณ์นี้ สามารถสลับไปใช้โหมด "อัปโหลดรูป QR Code" เพื่อสแกนจากภาพหน้าจอหรือรูปถ่ายได้'
          );
        } else {
          setCameraError(
            'ไม่สามารถเปิดกล้องได้ในขณะนี้ (เบราว์เซอร์อาจต้องใช้ HTTPS) กรุณาใช้โหมด "อัปโหลดรูป QR Code" แทน'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      void stopCamera();
    };
  }, [mode, retrySeed, cameraContainerId, handleSuccess, stopCamera]);

  const handleClose = async () => {
    await stopCamera();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadBusy(true);
    setUploadError(null);
    try {
      const fileScanner = new Html5Qrcode(fileContainerId, { verbose: false });
      try {
        const decodedText = await fileScanner.scanFile(file, false);
        const code = extractTrackingCode(decodedText);
        if (!code) {
          setUploadError('อ่าน QR Code ได้ แต่ไม่พบรหัสติดตามใบคดีที่ถูกต้อง');
        } else {
          handledRef.current = true;
          await stopCamera();
          onDecoded(code);
        }
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // ignore
        }
      }
    } catch {
      setUploadError(
        'ไม่พบ QR Code ในรูปภาพที่เลือก กรุณาลองใช้รูปที่ชัดเจนและเห็น QR Code ครบทั้งกรอบ'
      );
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="สแกน QR Code ใบรับฝากเอกสาร"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between bg-teal-800 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold">สแกน QR Code ใบคดี</h2>
              <p className="text-xs text-teal-100">ส่องกล้องที่ QR บนใบรับฝาก หรืออัปโหลดรูปภาพ</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClose()}
            className="rounded-lg p-1.5 text-teal-100 transition hover:bg-teal-700 hover:text-white"
            aria-label="ปิดหน้าต่างสแกน"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="border-b border-slate-100 bg-slate-50 p-3">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                setMode('camera');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                mode === 'camera'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="h-4 w-4" />
              สแกนด้วยกล้อง
            </button>
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                setMode('upload');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                mode === 'upload'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImageUp className="h-4 w-4" />
              อัปโหลดรูป QR Code
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5">
          {mode === 'camera' ? (
            <div className="space-y-4">
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
                <div
                  id={cameraContainerId}
                  className="min-h-[280px] w-full [&_video]:w-full [&_video]:rounded-2xl [&_video]:object-cover"
                />

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/90 text-white">
                    <Loader2 className="h-7 w-7 animate-spin text-teal-400" />
                    <span className="text-xs font-medium text-slate-200">
                      กำลังเปิดกล้องสำหรับสแกน QR Code...
                    </span>
                  </div>
                )}

                {cameraState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-50 p-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
                      <AlertCircle className="h-6 w-6" />
                    </div>
                    <p className="mt-3 text-xs font-medium leading-relaxed text-slate-700">
                      {cameraError}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMode('upload')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800"
                      >
                        <ImageUp className="h-3.5 w-3.5" />
                        อัปโหลดรูป QR แทน
                      </button>
                      <button
                        type="button"
                        onClick={() => setRetrySeed((s) => s + 1)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        ลองใหม่
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {cameraState === 'active' && (
                <div className="flex items-center justify-center gap-2 rounded-xl bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800">
                  <ScanLine className="h-4 w-4 shrink-0 animate-pulse text-teal-700" />
                  <span>วาง QR Code ให้อยู่ภายในกรอบ ระบบจะอ่านรหัสติดตามอัตโนมัติ</span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-teal-300 bg-teal-50/40 px-6 py-10 text-center transition hover:border-teal-500 hover:bg-teal-50/80">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-teal-700 shadow-sm ring-1 ring-teal-200">
                  {uploadBusy ? (
                    <Loader2 className="h-7 w-7 animate-spin" />
                  ) : (
                    <ImageUp className="h-7 w-7" />
                  )}
                </div>
                <div className="mt-3 font-display text-sm font-bold text-slate-900">
                  {uploadBusy ? 'กำลังอ่าน QR Code จากรูปภาพ...' : 'คลิกเพื่อเลือกรูปภาพ QR Code'}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  รองรับไฟล์รูปภาพ PNG, JPG, WebP หรือภาพหน้าจอ (Screenshot) ใบรับฝากเอกสาร
                </p>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadBusy}
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {uploadError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          )}

          {/* Hidden container required by Html5Qrcode.scanFile */}
          <div id={fileContainerId} className="hidden" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
