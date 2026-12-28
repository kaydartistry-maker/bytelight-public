// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The round photo crop: the companion card and the move-in screens share it.
import React, { useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import { Check, Minus, Plus } from 'lucide-react';
import { HOUSE_WORDS } from '@bytelight/shared';
import getCroppedImg from '../lib/cropImage';

interface PhotoCropProps {
  src: string;
  onCancel: () => void;
  onFull: () => void;
  /** The 400px face for the card, and the same crop at up to 1024px. */
  onApply: (cropped: string, large: string) => void;
}

const NO_FLIP = { horizontal: false, vertical: false };

export function PhotoCrop({ src, onCancel, onFull, onApply }: PhotoCropProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const words = HOUSE_WORDS.faces;

  const apply = async () => {
    if (!area) return;
    try {
      onApply(await getCroppedImg(src, area, 0, NO_FLIP, 400), await getCroppedImg(src, area, 0, NO_FLIP, 1024));
    } catch (e) {
      console.error('Crop failed:', e);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col">
      <div className="relative flex-1">
        <Cropper
          image={src}
          crop={crop}
          zoom={zoom}
          minZoom={0.1}
          maxZoom={10}
          aspect={1}
          cropShape="round"
          onCropChange={setCrop}
          onCropComplete={(_area, pixels) => setArea(pixels)}
          onZoomChange={setZoom}
          restrictPosition={false}
        />
      </div>
      <div className="p-4 bg-neutral-900 border-t border-white/10 flex flex-col gap-4" style={{ paddingBottom: 'calc(var(--sab, 0px) + 1rem)' }}>
        <div className="flex items-center gap-4 px-2">
          <Minus size={14} className="text-white/40" />
          <input
            type="range"
            aria-label="Zoom"
            value={zoom}
            min={0.1}
            max={10}
            step={0.1}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="flex-1 accent-white h-1 bg-white/20 rounded-lg appearance-none cursor-pointer"
          />
          <Plus size={14} className="text-white/40" />
        </div>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-white/70 hover:text-white">
            {words.cropCancel}
          </button>
          <button type="button" onClick={onFull} className="px-4 py-2 text-[10px] font-bold uppercase tracking-widest border border-white/20 text-white rounded-full hover:bg-white/10">
            {words.cropFull}
          </button>
          <button
            type="button"
            onClick={() => void apply()}
            className="flex items-center gap-2 px-5 py-2 bg-white text-black text-[10px] font-bold uppercase tracking-widest rounded-full hover:bg-white/90"
          >
            <Check size={16} /> {words.cropApply}
          </button>
        </div>
      </div>
    </div>
  );
}
