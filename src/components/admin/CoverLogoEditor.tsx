import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ImagePlus,
  Move,
  RotateCcw,
  RotateCw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CoverLogoFrame } from '../../types/erapor';

export interface DualCoverLogoValue {
  topLogoUrl: string;
  topSizeMm: number;
  topFrame: CoverLogoFrame;
  centerLogoUrl: string;
  centerSizeMm: number;
  centerFrame: CoverLogoFrame;
  hideMiddleLogo: boolean;
}

interface CoverLogoEditorProps {
  schoolName: string;
  value: DualCoverLogoValue;
  onChange: (next: DualCoverLogoValue) => void;
}

type LogoSlot = 'top' | 'center';

interface SlotTransform {
  zoom: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
}

const DEFAULT_TRANSFORM: SlotTransform = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
};

const CANVAS_PX = 360;

function bakeLogoCanvas(
  img: HTMLImageElement,
  zoom: number,
  offsetX: number,
  offsetY: number,
  rotationDeg: number
): string {
  const renderAtSize = (dim: number, mime: 'image/png' | 'image/jpeg', quality?: number): string => {
    const canvas = document.createElement('canvas');
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dim, dim);
    } else {
      ctx.clearRect(0, 0, dim, dim);
    }

    const scaleRatio = dim / CANVAS_PX;
    const baseScale = Math.min(dim / img.naturalWidth, dim / img.naturalHeight) * 0.95;
    const finalScale = baseScale * zoom;

    ctx.save();
    ctx.translate(dim / 2 + offsetX * scaleRatio, dim / 2 + offsetY * scaleRatio);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.scale(finalScale, finalScale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();

    return canvas.toDataURL(mime, quality);
  };

  const pngFull = renderAtSize(CANVAS_PX, 'image/png');
  if (pngFull.length <= 165000) return pngFull;

  const pngMedium = renderAtSize(260, 'image/png');
  if (pngMedium.length <= 165000) return pngMedium;

  const jpegHigh = renderAtSize(CANVAS_PX, 'image/jpeg', 0.85);
  if (jpegHigh.length <= 165000) return jpegHigh;

  return renderAtSize(260, 'image/jpeg', 0.78);
}

export function CoverLogoEditor({ schoolName, value, onChange }: CoverLogoEditorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSlot, setActiveSlot] = useState<LogoSlot>('top');

  const [rawSources, setRawSources] = useState<Record<LogoSlot, string>>({
    top: '',
    center: '',
  });
  const [transforms, setTransforms] = useState<Record<LogoSlot, SlotTransform>>({
    top: { ...DEFAULT_TRANSFORM },
    center: { ...DEFAULT_TRANSFORM },
  });
  const [loadedImgs, setLoadedImgs] = useState<Record<LogoSlot, HTMLImageElement | null>>({
    top: null,
    center: null,
  });
  const [uploadError, setUploadError] = useState<string | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  const activeSavedUrl = activeSlot === 'top' ? value.topLogoUrl : value.centerLogoUrl;
  const activeRawUrl = rawSources[activeSlot];
  const activeDisplaySrc = activeRawUrl || activeSavedUrl;
  const activeTransform = transforms[activeSlot];
  const activeSizeMm = activeSlot === 'top' ? value.topSizeMm : value.centerSizeMm;
  const activeFrame = activeSlot === 'top' ? value.topFrame : value.centerFrame;

  // Keep loaded HTMLImageElement synced for whichever slot is active
  useEffect(() => {
    if (!activeDisplaySrc) {
      setLoadedImgs((prev) => ({ ...prev, [activeSlot]: null }));
      return;
    }
    const img = new Image();
    img.onload = () => {
      setLoadedImgs((prev) => ({ ...prev, [activeSlot]: img }));
    };
    img.src = activeDisplaySrc;
  }, [activeDisplaySrc, activeSlot]);

  const updateActiveSlotUrl = useCallback(
    (slot: LogoSlot, bakedUrl: string) => {
      if (slot === 'top') {
        onChange({ ...value, topLogoUrl: bakedUrl });
      } else {
        onChange({ ...value, centerLogoUrl: bakedUrl });
      }
    },
    [onChange, value]
  );

  const commitSlotTransform = useCallback(
    (slot: LogoSlot, nextT: SlotTransform, imgOverride?: HTMLImageElement) => {
      const targetImg = imgOverride || loadedImgs[slot];
      if (!targetImg) return;
      const baked = bakeLogoCanvas(
        targetImg,
        nextT.zoom,
        nextT.offsetX,
        nextT.offsetY,
        nextT.rotation
      );
      if (baked) {
        updateActiveSlotUrl(slot, baked);
      }
    },
    [loadedImgs, updateActiveSlotUrl]
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setUploadError('Format file harus JPG atau PNG.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Ukuran file maksimal 5 MB.');
      return;
    }

    const targetSlot = activeSlot;
    setUploadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      setRawSources((prev) => ({ ...prev, [targetSlot]: rawDataUrl }));
      setTransforms((prev) => ({ ...prev, [targetSlot]: { ...DEFAULT_TRANSFORM } }));

      const img = new Image();
      img.onload = () => {
        setLoadedImgs((prev) => ({ ...prev, [targetSlot]: img }));
        commitSlotTransform(targetSlot, DEFAULT_TRANSFORM, img);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleResetSlot = () => {
    const targetSlot = activeSlot;
    setRawSources((prev) => ({ ...prev, [targetSlot]: '' }));
    setLoadedImgs((prev) => ({ ...prev, [targetSlot]: null }));
    setTransforms((prev) => ({ ...prev, [targetSlot]: { ...DEFAULT_TRANSFORM } }));
    setUploadError(null);

    if (targetSlot === 'top') {
      onChange({
        ...value,
        topLogoUrl: '',
        topSizeMm: 38,
        topFrame: 'none',
      });
    } else {
      onChange({
        ...value,
        centerLogoUrl: '',
        centerSizeMm: 44,
        centerFrame: 'none',
        hideMiddleLogo: false,
      });
    }
  };

  const handleCenterTransform = () => {
    const targetSlot = activeSlot;
    const resetT = { ...DEFAULT_TRANSFORM };
    setTransforms((prev) => ({ ...prev, [targetSlot]: resetT }));
    commitSlotTransform(targetSlot, resetT);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeDisplaySrc) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: activeTransform.offsetX,
      origOffsetY: activeTransform.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = Math.round((e.clientX - dragStateRef.current.startX) * (CANVAS_PX / 192));
    const dy = Math.round((e.clientY - dragStateRef.current.startY) * (CANVAS_PX / 192));
    const nextX = Math.max(-140, Math.min(140, dragStateRef.current.origOffsetX + dx));
    const nextY = Math.max(-140, Math.min(140, dragStateRef.current.origOffsetY + dy));
    setTransforms((prev) => ({
      ...prev,
      [activeSlot]: { ...prev[activeSlot], offsetX: nextX, offsetY: nextY },
    }));
  };

  const handlePointerUp = () => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    commitSlotTransform(activeSlot, transforms[activeSlot]);
  };

  const getFrameClass = (frame: CoverLogoFrame) =>
    frame === 'circle'
      ? 'rounded-full border border-slate-800 bg-white'
      : frame === 'square'
      ? 'rounded-xl border border-slate-800 bg-white'
      : '';

  return (
    <div className="pt-4 border-t border-slate-200 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900">Pengaturan 2 Logo Cover Rapor (.JPG / .PNG)</h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Unggah dan sesuaikan posisi, skala zoom, bingkai, serta ukuran cetak untuk <strong>Logo 1 (Atas Cover)</strong> dan <strong>Logo 2 (Tengah / Sekolah)</strong>.
          </p>
        </div>

        {/* Selector 2 Slot Logo */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => {
              setActiveSlot('top');
              setUploadError(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeSlot === 'top' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Logo 1 · Atas {value.topLogoUrl ? '(Kustom)' : '(Bawaan)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSlot('center');
              setUploadError(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeSlot === 'center' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Logo 2 · Tengah {value.centerLogoUrl ? '(Kustom)' : '(Bawaan)'}
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {uploadError}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Editor Kanvas & Kontrol Presisi untuk Slot Aktif */}
        <div className="lg:col-span-8 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="text-xs">
              <span className="font-bold text-slate-900">
                {activeSlot === 'top'
                  ? 'Logo 1 · Atas Cover (Logo Daerah / Kemendikdasmen)'
                  : 'Logo 2 · Tengah Cover (Emblem Sekolah)'}
              </span>
              <p className="text-slate-500 mt-0.5">
                {activeSlot === 'top'
                  ? 'Ditampilkan di bagian paling atas halaman Cover sebelum tulisan SEKOLAH DASAR (SD).'
                  : 'Ditampilkan di bagian tengah halaman Cover di bawah tulisan SEKOLAH DASAR (SD).'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                {activeDisplaySrc
                  ? `Ganti ${activeSlot === 'top' ? 'Logo 1' : 'Logo 2'}`
                  : `Upload ${activeSlot === 'top' ? 'Logo 1' : 'Logo 2'} (JPG/PNG)`}
              </button>
              {activeDisplaySrc && (
                <button
                  type="button"
                  onClick={handleResetSlot}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reset Bawaan
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,.jpg,.jpeg,.png"
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-12 gap-5 items-center">
            {/* Interactive Crop & Align Viewport */}
            <div className="sm:col-span-5 flex flex-col items-center space-y-2">
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`relative w-48 h-48 border border-slate-300 bg-white overflow-hidden select-none touch-none flex items-center justify-center ${
                  activeDisplaySrc ? 'cursor-grab active:cursor-grabbing' : ''
                } ${activeFrame === 'circle' ? 'rounded-full' : activeFrame === 'square' ? 'rounded-xl' : 'rounded-lg'}`}
                title={activeDisplaySrc ? 'Seret untuk menggeser posisi logo' : ''}
              >
                {/* Grid Transparansi */}
                <div
                  className="absolute inset-0 opacity-35 pointer-events-none"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  }}
                />
                {/* Crosshair Tengah */}
                <div className="absolute inset-y-0 left-1/2 w-px bg-sky-500/35 pointer-events-none" />
                <div className="absolute inset-x-0 top-1/2 h-px bg-sky-500/35 pointer-events-none" />

                {activeDisplaySrc ? (
                  <img
                    src={activeDisplaySrc}
                    alt={`Editor ${activeSlot === 'top' ? 'Logo Atas' : 'Logo Tengah'}`}
                    draggable={false}
                    className="max-w-[95%] max-h-[95%] object-contain pointer-events-none select-none"
                    style={
                      activeRawUrl
                        ? {
                            transform: `translate(${(activeTransform.offsetX * 192) / CANVAS_PX}px, ${(activeTransform.offsetY * 192) / CANVAS_PX}px) rotate(${activeTransform.rotation}deg) scale(${activeTransform.zoom})`,
                            transformOrigin: 'center center',
                          }
                        : {
                            transform: `translate(${(activeTransform.offsetX * 192) / CANVAS_PX}px, ${(activeTransform.offsetY * 192) / CANVAS_PX}px) rotate(${activeTransform.rotation}deg) scale(${activeTransform.zoom})`,
                            transformOrigin: 'center center',
                          }
                    }
                  />
                ) : (
                  <div className="relative z-10 text-center px-4 text-xs text-slate-500">
                    <ImagePlus className="w-7 h-7 mx-auto text-slate-400 mb-1.5" />
                    Belum ada file kustom untuk {activeSlot === 'top' ? 'Logo 1 (Atas)' : 'Logo 2 (Tengah)'}.
                  </div>
                )}
              </div>
              {activeDisplaySrc && (
                <p className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Move className="w-3 h-3" />
                  Seret gambar di kotak untuk menggeser presisi
                </p>
              )}
            </div>

            {/* Sliders Presisi */}
            <div className="sm:col-span-7 space-y-3.5 text-xs">
              <div>
                <div className="flex justify-between font-medium text-slate-700 mb-1">
                  <span>Zoom / Skala Gambar</span>
                  <span className="font-mono-num text-slate-900">{Math.round(activeTransform.zoom * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!activeDisplaySrc}
                    onClick={() => {
                      const nextT = {
                        ...activeTransform,
                        zoom: Math.max(0.5, Number((activeTransform.zoom - 0.05).toFixed(2))),
                      };
                      setTransforms((prev) => ({ ...prev, [activeSlot]: nextT }));
                      commitSlotTransform(activeSlot, nextT);
                    }}
                    className="p-1.5 border border-slate-300 bg-white rounded-md hover:bg-slate-100 disabled:opacity-40"
                    aria-label="Perkecil zoom"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.05}
                    disabled={!activeDisplaySrc}
                    value={activeTransform.zoom}
                    onChange={(e) => {
                      const nextT = { ...activeTransform, zoom: Number(e.target.value) };
                      setTransforms((prev) => ({ ...prev, [activeSlot]: nextT }));
                      commitSlotTransform(activeSlot, nextT);
                    }}
                    className="w-full accent-sky-600"
                  />
                  <button
                    type="button"
                    disabled={!activeDisplaySrc}
                    onClick={() => {
                      const nextT = {
                        ...activeTransform,
                        zoom: Math.min(2.4, Number((activeTransform.zoom + 0.05).toFixed(2))),
                      };
                      setTransforms((prev) => ({ ...prev, [activeSlot]: nextT }));
                      commitSlotTransform(activeSlot, nextT);
                    }}
                    className="p-1.5 border border-slate-300 bg-white rounded-md hover:bg-slate-100 disabled:opacity-40"
                    aria-label="Perbesar zoom"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between font-medium text-slate-700 mb-1">
                    <span>Geser X</span>
                    <span className="font-mono-num">{activeTransform.offsetX}px</span>
                  </div>
                  <input
                    type="range"
                    min={-120}
                    max={120}
                    step={2}
                    disabled={!activeDisplaySrc}
                    value={activeTransform.offsetX}
                    onChange={(e) => {
                      const nextT = { ...activeTransform, offsetX: Number(e.target.value) };
                      setTransforms((prev) => ({ ...prev, [activeSlot]: nextT }));
                      commitSlotTransform(activeSlot, nextT);
                    }}
                    className="w-full accent-sky-600"
                  />
                </div>
                <div>
                  <div className="flex justify-between font-medium text-slate-700 mb-1">
                    <span>Geser Y</span>
                    <span className="font-mono-num">{activeTransform.offsetY}px</span>
                  </div>
                  <input
                    type="range"
                    min={-120}
                    max={120}
                    step={2}
                    disabled={!activeDisplaySrc}
                    value={activeTransform.offsetY}
                    onChange={(e) => {
                      const nextT = { ...activeTransform, offsetY: Number(e.target.value) };
                      setTransforms((prev) => ({ ...prev, [activeSlot]: nextT }));
                      commitSlotTransform(activeSlot, nextT);
                    }}
                    className="w-full accent-sky-600"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between font-medium text-slate-700 mb-1">
                    <span>Ukuran Cetak</span>
                    <span className="font-mono-num font-semibold text-sky-700">{activeSizeMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={75}
                    step={1}
                    disabled={!activeDisplaySrc}
                    value={activeSizeMm}
                    onChange={(e) => {
                      const mm = Number(e.target.value);
                      if (activeSlot === 'top') {
                        onChange({ ...value, topSizeMm: mm });
                      } else {
                        onChange({ ...value, centerSizeMm: mm });
                      }
                    }}
                    className="w-full accent-sky-600"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Bingkai Logo</label>
                  <select
                    disabled={!activeDisplaySrc}
                    value={activeFrame}
                    onChange={(e) => {
                      const nextFrame = e.target.value as CoverLogoFrame;
                      if (activeSlot === 'top') {
                        onChange({ ...value, topFrame: nextFrame });
                      } else {
                        onChange({ ...value, centerFrame: nextFrame });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs disabled:opacity-50"
                  >
                    <option value="none">Tanpa Bingkai</option>
                    <option value="square">Kotak Garis Tipis</option>
                    <option value="circle">Lingkaran</option>
                  </select>
                </div>
              </div>

              {activeSlot === 'center' && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={value.hideMiddleLogo}
                    onChange={(e) => onChange({ ...value, hideMiddleLogo: e.target.checked })}
                    className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <span>Sembunyikan logo tengah di cover (hanya pakai Logo 1 di atas)</span>
                </label>
              )}

              {activeDisplaySrc && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const nextT = {
                        ...activeTransform,
                        rotation: (activeTransform.rotation + 90) % 360,
                      };
                      setTransforms((prev) => ({ ...prev, [activeSlot]: nextT }));
                      commitSlotTransform(activeSlot, nextT);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 text-[11px] font-medium"
                  >
                    <RotateCw className="w-3 h-3" />
                    Putar 90°
                  </button>
                  <button
                    type="button"
                    onClick={handleCenterTransform}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 text-[11px] font-medium"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Pusatkan (Reset Posisi)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mini Live Cover Rapor Preview (Menampilkan 2 Logo Sekaligus) */}
        <div className="lg:col-span-4 bg-slate-100 border border-slate-200 rounded-xl p-4 flex flex-col items-center space-y-2.5">
          <p className="text-[11px] font-semibold text-slate-600">Pratinjau Live 2 Logo Cover</p>
          <div className="w-[158px] h-[222px] bg-white border border-slate-300 shadow-xs p-3 flex flex-col items-center justify-between text-center text-slate-900">
            <div className="flex flex-col items-center space-y-1.5">
              {/* Slot 1: Logo Atas */}
              <button
                type="button"
                onClick={() => setActiveSlot('top')}
                title="Klik untuk mengedit Logo 1 (Atas)"
                className={`p-0.5 rounded transition-all ${
                  activeSlot === 'top' ? 'ring-2 ring-sky-500 ring-offset-1' : 'hover:ring-1 hover:ring-slate-300'
                }`}
              >
                {value.topLogoUrl ? (
                  <div
                    className={`flex items-center justify-center overflow-hidden ${getFrameClass(value.topFrame)}`}
                    style={{
                      width: `${Math.round(value.topSizeMm * 0.78)}px`,
                      height: `${Math.round(value.topSizeMm * 0.78)}px`,
                    }}
                  >
                    <img src={value.topLogoUrl} alt="Logo Atas" className="w-full h-full object-contain" />
                  </div>
                ) : (
                  <div className="w-9 h-9 rounded border border-slate-300 bg-amber-100 flex items-center justify-center text-[6.5px] font-bold text-slate-700">
                    LOGO 1
                  </div>
                )}
              </button>

              <div>
                <p className="text-[7.5px] font-bold leading-tight">SEKOLAH DASAR</p>
                <p className="text-[7px] font-bold leading-tight">( SD )</p>
              </div>

              {/* Slot 2: Logo Tengah */}
              {!value.hideMiddleLogo && (
                <button
                  type="button"
                  onClick={() => setActiveSlot('center')}
                  title="Klik untuk mengedit Logo 2 (Tengah)"
                  className={`p-0.5 rounded transition-all ${
                    activeSlot === 'center' ? 'ring-2 ring-sky-500 ring-offset-1' : 'hover:ring-1 hover:ring-slate-300'
                  }`}
                >
                  {value.centerLogoUrl ? (
                    <div
                      className={`flex items-center justify-center overflow-hidden ${getFrameClass(value.centerFrame)}`}
                      style={{
                        width: `${Math.round(value.centerSizeMm * 0.8)}px`,
                        height: `${Math.round(value.centerSizeMm * 0.8)}px`,
                      }}
                    >
                      <img src={value.centerLogoUrl} alt="Logo Tengah" className="w-full h-full object-contain" />
                    </div>
                  ) : (
                    <div className="w-11 h-11 rounded border border-slate-700 bg-slate-50 flex items-center justify-center text-[6px] font-bold px-0.5 leading-tight">
                      {schoolName.slice(0, 14)}
                    </div>
                  )}
                </button>
              )}
            </div>

            <div className="w-full space-y-1">
              <div className="border border-black py-0.5 text-[6px] font-bold">NAMA PESERTA DIDIK</div>
              <div className="border border-black py-0.5 text-[6px] font-bold">NISN / NIS</div>
            </div>

            <div className="text-[5.5px] font-bold leading-tight">
              KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH
            </div>
          </div>

          <p className="text-[11px] text-slate-500 text-center">
            Klik langsung pada area Logo 1 atau Logo 2 di pratinjau untuk berpindah editor.
          </p>
        </div>
      </div>
    </div>
  );
}
