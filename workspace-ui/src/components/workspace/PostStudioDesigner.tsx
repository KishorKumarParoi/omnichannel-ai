import {
  ChangeEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  Diamond,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Grid,
  Image as ImageIcon,
  Layers,
  Minus,
  MousePointer,
  Palette,
  Pen,
  Plus,
  Redo2,
  Save,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardTrayCard,
} from './BoardSurface';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export type StudioMode = 'photoshop' | 'excalidraw';

export interface StudioFormatPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  safeMarginPct: number;
  platforms: string;
}

export const STUDIO_FORMAT_PRESETS: StudioFormatPreset[] = [
  {
    id: 'ig-feed-45',
    label: 'Instagram / Facebook Feed (4:5)',
    width: 1080,
    height: 1350,
    safeMarginPct: 7,
    platforms: 'Instagram, Facebook',
  },
  {
    id: 'li-fb-card',
    label: 'LinkedIn & Facebook Card (1.91:1)',
    width: 1200,
    height: 628,
    safeMarginPct: 6,
    platforms: 'LinkedIn, Facebook',
  },
  {
    id: 'x-card',
    label: 'X (Twitter) Media Post (16:9)',
    width: 1600,
    height: 900,
    safeMarginPct: 6,
    platforms: 'X',
  },
  {
    id: 'reel-916',
    label: 'Instagram Reel / Story (9:16)',
    width: 1080,
    height: 1920,
    safeMarginPct: 14,
    platforms: 'Instagram',
  },
  {
    id: 'square-11',
    label: 'Universal Square (1:1)',
    width: 1080,
    height: 1080,
    safeMarginPct: 7,
    platforms: 'Instagram, Facebook, LinkedIn, X',
  },
];

export type CanvasLayerKind = 'text' | 'shape' | 'image';

export interface CanvasLayer {
  id: string;
  name: string;
  kind: CanvasLayerKind;
  visible: boolean;
  locked: boolean;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  width: number; // percentage 1..100
  height: number; // percentage 1..100
  opacity: number; // 0..100
  // Text props
  text?: string;
  fontSize?: number;
  fontWeight?: '600' | '700' | '800';
  fontFamily?: string;
  color?: string;
  align?: 'left' | 'center' | 'right';
  // Shape props
  shapeType?: 'rect' | 'pill' | 'circle';
  fillColor?: string;
  borderColor?: string;
  // Image props
  imageSrc?: string;
}

export interface CanvasFilters {
  brightness: number; // 50..150
  contrast: number; // 50..150
  saturate: number; // 0..200
  blur: number; // 0..12
  sepia: number; // 0..100
  grayscale: number; // 0..100
  vignette: number; // 0..100
}

export interface PhotoshopDocument {
  formatId: string;
  backgroundType: 'gradient' | 'solid';
  bgColorA: string;
  bgColorB: string;
  filters: CanvasFilters;
  layers: CanvasLayer[];
}

const DEFAULT_FILTERS: CanvasFilters = {
  brightness: 100,
  contrast: 105,
  saturate: 110,
  blur: 0,
  sepia: 0,
  grayscale: 0,
  vignette: 20,
};

interface StudioTemplate {
  id: string;
  name: string;
  badge: string;
  bgColorA: string;
  bgColorB: string;
  layers: CanvasLayer[];
}

const STUDIO_TEMPLATES: StudioTemplate[] = [
  {
    id: 'luxury-promo',
    name: 'OmniVoice Signature',
    badge: 'High-Converting',
    bgColorA: '#0F172A',
    bgColorB: '#1D4ED8',
    layers: [
      {
        id: 'l-badge',
        name: 'Top Pill Badge',
        kind: 'shape',
        visible: true,
        locked: false,
        x: 8,
        y: 10,
        width: 46,
        height: 8,
        opacity: 95,
        shapeType: 'pill',
        fillColor: '#10B981',
      },
      {
        id: 'l-badge-txt',
        name: 'Badge Label',
        kind: 'text',
        visible: true,
        locked: false,
        x: 11,
        y: 12,
        width: 40,
        height: 6,
        opacity: 100,
        text: '24/7 AI RECEPTIONIST',
        fontSize: 22,
        fontWeight: '800',
        fontFamily: 'Inter, sans-serif',
        color: '#052E16',
        align: 'left',
      },
      {
        id: 'l-headline',
        name: 'Main Headline',
        kind: 'text',
        visible: true,
        locked: false,
        x: 8,
        y: 28,
        width: 84,
        height: 28,
        opacity: 100,
        text: 'Zero Missed Calls.\nInstant Bookings.',
        fontSize: 64,
        fontWeight: '800',
        fontFamily: 'Plus Jakarta Sans, Inter, sans-serif',
        color: '#FFFFFF',
        align: 'left',
      },
      {
        id: 'l-sub',
        name: 'Subheadline',
        kind: 'text',
        visible: true,
        locked: false,
        x: 8,
        y: 58,
        width: 80,
        height: 14,
        opacity: 90,
        text: 'Reply "BOOK" on WhatsApp or IG DM to lock in your consultation in 12 seconds.',
        fontSize: 28,
        fontWeight: '600',
        fontFamily: 'Inter, sans-serif',
        color: '#CBD5E1',
        align: 'left',
      },
      {
        id: 'l-cta-bg',
        name: 'CTA Button',
        kind: 'shape',
        visible: true,
        locked: false,
        x: 8,
        y: 78,
        width: 44,
        height: 10,
        opacity: 100,
        shapeType: 'pill',
        fillColor: '#FACC15',
      },
      {
        id: 'l-cta-txt',
        name: 'CTA Text',
        kind: 'text',
        visible: true,
        locked: false,
        x: 12,
        y: 80.5,
        width: 36,
        height: 6,
        opacity: 100,
        text: 'BOOK YOUR SLOT →',
        fontSize: 24,
        fontWeight: '800',
        fontFamily: 'Inter, sans-serif',
        color: '#111827',
        align: 'center',
      },
    ],
  },
  {
    id: 'editorial-ivory',
    name: 'Luxury Studio Ivory',
    badge: 'Editorial',
    bgColorA: '#FAF8F5',
    bgColorB: '#EFE7DA',
    layers: [
      {
        id: 'l-iv-bar',
        name: 'Accent Rule',
        kind: 'shape',
        visible: true,
        locked: false,
        x: 10,
        y: 16,
        width: 18,
        height: 1.5,
        opacity: 100,
        shapeType: 'rect',
        fillColor: '#D97706',
      },
      {
        id: 'l-iv-head',
        name: 'Editorial Title',
        kind: 'text',
        visible: true,
        locked: false,
        x: 10,
        y: 22,
        width: 80,
        height: 28,
        opacity: 100,
        text: 'VIP Winter\nGlow Event',
        fontSize: 68,
        fontWeight: '800',
        fontFamily: 'Georgia, serif',
        color: '#1E293B',
        align: 'left',
      },
      {
        id: 'l-iv-sub',
        name: 'Offer Details',
        kind: 'text',
        visible: true,
        locked: false,
        x: 10,
        y: 56,
        width: 78,
        height: 16,
        opacity: 88,
        text: 'Complimentary skin consultation + priority scheduling for returning members.',
        fontSize: 28,
        fontWeight: '600',
        fontFamily: 'Inter, sans-serif',
        color: '#475569',
        align: 'left',
      },
      {
        id: 'l-iv-cta',
        name: 'CTA Pill',
        kind: 'shape',
        visible: true,
        locked: false,
        x: 10,
        y: 78,
        width: 48,
        height: 10,
        opacity: 100,
        shapeType: 'pill',
        fillColor: '#1E293B',
      },
      {
        id: 'l-iv-cta-txt',
        name: 'CTA Text',
        kind: 'text',
        visible: true,
        locked: false,
        x: 14,
        y: 80.5,
        width: 40,
        height: 6,
        opacity: 100,
        text: 'DM "VIP" TO RESERVE',
        fontSize: 23,
        fontWeight: '700',
        fontFamily: 'Inter, sans-serif',
        color: '#FAF8F5',
        align: 'center',
      },
    ],
  },
  {
    id: 'viral-stats',
    name: 'ROI & Proof Card',
    badge: 'LinkedIn / X',
    bgColorA: '#111827',
    bgColorB: '#4C1D95',
    layers: [
      {
        id: 'l-st-num',
        name: 'Hero Stat',
        kind: 'text',
        visible: true,
        locked: false,
        x: 8,
        y: 18,
        width: 84,
        height: 24,
        opacity: 100,
        text: '+34% Kept\nAppointments',
        fontSize: 66,
        fontWeight: '800',
        fontFamily: 'Plus Jakarta Sans, Inter, sans-serif',
        color: '#FACC15',
        align: 'left',
      },
      {
        id: 'l-st-desc',
        name: 'Stat Context',
        kind: 'text',
        visible: true,
        locked: false,
        x: 8,
        y: 52,
        width: 82,
        height: 20,
        opacity: 95,
        text: 'Automated Voice + WhatsApp reminders eliminate no-shows in 30 days.',
        fontSize: 30,
        fontWeight: '600',
        fontFamily: 'Inter, sans-serif',
        color: '#F8FAFC',
        align: 'left',
      },
    ],
  },
];

export type ExcalidrawTool =
  | 'select'
  | 'pen'
  | 'rect'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'text';

export interface ExcalidrawElement {
  id: string;
  type: Exclude<ExcalidrawTool, 'select'>;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: number;
  points?: Array<{ x: number; y: number }>;
  text?: string;
}

interface PostStudioDesignerProps {
  workspaceId: string;
  workspaceName: string;
  onAttachMedia: (dataUrl: string, label: string) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

function getLocalSceneKey(workspaceId: string, sceneKey: string) {
  return `omnivoice_excalidraw_${workspaceId}_${sceneKey}`;
}

export function PostStudioDesigner({
  workspaceId,
  workspaceName,
  onAttachMedia,
  onShowToast,
}: PostStudioDesignerProps) {
  const [studioMode, setStudioMode] = useState<StudioMode>('photoshop');

  // --- Photoshop-style Layered Canvas State ---
  const [doc, setDoc] = useState<PhotoshopDocument>(() => ({
    formatId: STUDIO_FORMAT_PRESETS[0].id,
    backgroundType: 'gradient',
    bgColorA: STUDIO_TEMPLATES[0].bgColorA,
    bgColorB: STUDIO_TEMPLATES[0].bgColorB,
    filters: { ...DEFAULT_FILTERS },
    layers: STUDIO_TEMPLATES[0].layers.map((l) => ({ ...l })),
  }));
  const [history, setHistory] = useState<PhotoshopDocument[]>([]);
  const [redoStack, setRedoStack] = useState<PhotoshopDocument[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string>(
    STUDIO_TEMPLATES[0].layers[2]?.id ?? ''
  );
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [draggingLayer, setDraggingLayer] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const psCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImagesRef = useRef<Record<string, HTMLImageElement>>({});

  const activeFormat = useMemo(
    () => STUDIO_FORMAT_PRESETS.find((f) => f.id === doc.formatId) ?? STUDIO_FORMAT_PRESETS[0],
    [doc.formatId]
  );

  const selectedLayer = useMemo(
    () => doc.layers.find((l) => l.id === selectedLayerId) ?? null,
    [doc.layers, selectedLayerId]
  );

  const commitDoc = useCallback((updater: (prev: PhotoshopDocument) => PhotoshopDocument) => {
    setDoc((prev) => {
      setHistory((h) => [...h.slice(-24), prev]);
      setRedoStack([]);
      return updater(prev);
    });
  }, []);

  function handleUndo() {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setRedoStack((r) => [...r, doc]);
    setDoc(previous);
  }

  function handleRedo() {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setHistory((h) => [...h, doc]);
    setDoc(next);
  }

  function applyTemplate(tpl: StudioTemplate) {
    commitDoc((prev) => ({
      ...prev,
      bgColorA: tpl.bgColorA,
      bgColorB: tpl.bgColorB,
      layers: tpl.layers.map((l) => ({ ...l })),
    }));
    setSelectedLayerId(tpl.layers[0]?.id ?? '');
    onShowToast(`Applied "${tpl.name}" template.`, 'info');
  }

  function addTextLayer() {
    const id = `l-txt-${Date.now()}`;
    const newLayer: CanvasLayer = {
      id,
      name: `Text Layer ${doc.layers.length + 1}`,
      kind: 'text',
      visible: true,
      locked: false,
      x: 12,
      y: 42,
      width: 76,
      height: 15,
      opacity: 100,
      text: `${workspaceName} · Priority Booking`,
      fontSize: 36,
      fontWeight: '700',
      fontFamily: 'Inter, sans-serif',
      color: '#FFFFFF',
      align: 'left',
    };
    commitDoc((prev) => ({ ...prev, layers: [...prev.layers, newLayer] }));
    setSelectedLayerId(id);
  }

  function addShapeLayer(shapeType: 'rect' | 'pill' | 'circle') {
    const id = `l-shp-${Date.now()}`;
    const newLayer: CanvasLayer = {
      id,
      name: shapeType === 'circle' ? 'Circle Accent' : shapeType === 'pill' ? 'Pill Badge' : 'Rect Overlay',
      kind: 'shape',
      visible: true,
      locked: false,
      x: 20,
      y: 25,
      width: shapeType === 'circle' ? 24 : 40,
      height: shapeType === 'circle' ? 24 : 12,
      opacity: 85,
      shapeType,
      fillColor: '#3B82F6',
    };
    commitDoc((prev) => ({ ...prev, layers: [...prev.layers, newLayer] }));
    setSelectedLayerId(id);
  }

  function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const id = `l-img-${Date.now()}`;
      const img = new Image();
      img.onload = () => {
        loadedImagesRef.current[id] = img;
        const newLayer: CanvasLayer = {
          id,
          name: file.name.slice(0, 24),
          kind: 'image',
          visible: true,
          locked: false,
          x: 10,
          y: 15,
          width: 80,
          height: 55,
          opacity: 100,
          imageSrc: dataUrl,
        };
        commitDoc((prev) => ({ ...prev, layers: [...prev.layers, newLayer] }));
        setSelectedLayerId(id);
        onShowToast(`Added image layer "${file.name}".`, 'success');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function updateSelectedLayer(patch: Partial<CanvasLayer>) {
    if (!selectedLayerId) return;
    setDoc((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === selectedLayerId ? { ...l, ...patch } : l)),
    }));
  }

  function moveLayer(id: string, direction: -1 | 1) {
    commitDoc((prev) => {
      const idx = prev.layers.findIndex((l) => l.id === id);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.layers.length) return prev;
      const copy = [...prev.layers];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return { ...prev, layers: copy };
    });
  }

  function deleteLayer(id: string) {
    commitDoc((prev) => ({
      ...prev,
      layers: prev.layers.filter((l) => l.id !== id),
    }));
    if (selectedLayerId === id) {
      setSelectedLayerId('');
    }
  }

  // Render Photoshop canvas whenever doc or safe-zone changes
  const renderPhotoshopCanvas = useCallback(
    (includeGuides: boolean) => {
      const canvas = psCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = activeFormat.width;
      const h = activeFormat.height;
      canvas.width = w;
      canvas.height = h;

      ctx.clearRect(0, 0, w, h);

      // Apply CSS-like canvas filters
      const f = doc.filters;
      ctx.save();
      ctx.filter = `brightness(${f.brightness}%) contrast(${f.contrast}%) saturate(${f.saturate}%) blur(${f.blur}px) sepia(${f.sepia}%) grayscale(${f.grayscale}%)`;

      if (doc.backgroundType === 'gradient') {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, doc.bgColorA);
        grad.addColorStop(1, doc.bgColorB);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = doc.bgColorA;
      }
      ctx.fillRect(0, 0, w, h);

      // Draw layers bottom-to-top
      for (const layer of doc.layers) {
        if (!layer.visible) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
        const lx = (layer.x / 100) * w;
        const ly = (layer.y / 100) * h;
        const lw = (layer.width / 100) * w;
        const lh = (layer.height / 100) * h;

        if (layer.kind === 'image' && layer.imageSrc) {
          let img = loadedImagesRef.current[layer.id];
          if (!img) {
            img = new Image();
            img.src = layer.imageSrc;
            loadedImagesRef.current[layer.id] = img;
          }
          if (img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, lx, ly, lw, lh);
          }
        } else if (layer.kind === 'shape') {
          ctx.fillStyle = layer.fillColor || '#3B82F6';
          if (layer.shapeType === 'circle') {
            ctx.beginPath();
            ctx.ellipse(lx + lw / 2, ly + lh / 2, lw / 2, lh / 2, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const radius = layer.shapeType === 'pill' ? Math.min(lw, lh) / 2 : 16;
            ctx.beginPath();
            ctx.roundRect(lx, ly, lw, lh, radius);
            ctx.fill();
          }
        } else if (layer.kind === 'text' && layer.text) {
          const size = layer.fontSize || 36;
          const weight = layer.fontWeight || '700';
          const family = layer.fontFamily || 'Inter, sans-serif';
          ctx.font = `${weight} ${size}px ${family}`;
          ctx.fillStyle = layer.color || '#FFFFFF';
          ctx.textBaseline = 'top';
          const align = layer.align || 'left';
          ctx.textAlign = align;
          const anchorX =
            align === 'center' ? lx + lw / 2 : align === 'right' ? lx + lw : lx;

          const lines = layer.text.split('\n');
          const lineHeight = size * 1.2;
          lines.forEach((line, idx) => {
            ctx.fillText(line, anchorX, ly + idx * lineHeight, lw);
          });
        }
        ctx.restore();
      }
      ctx.restore();

      // Vignette overlay
      if (f.vignette > 0) {
        const vig = ctx.createRadialGradient(
          w / 2,
          h / 2,
          Math.min(w, h) * 0.25,
          w / 2,
          h / 2,
          Math.max(w, h) * 0.72
        );
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, `rgba(0,0,0,${(f.vignette / 100) * 0.65})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }

      if (includeGuides && showSafeZone) {
        const marginX = (activeFormat.safeMarginPct / 100) * w;
        const marginY = (activeFormat.safeMarginPct / 100) * h;
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 8]);
        ctx.strokeRect(marginX, marginY, w - marginX * 2, h - marginY * 2);
        ctx.restore();
      }
    },
    [activeFormat, doc, showSafeZone]
  );

  useEffect(() => {
    if (studioMode === 'photoshop') {
      renderPhotoshopCanvas(true);
    }
  }, [studioMode, renderPhotoshopCanvas]);

  function handlePsCanvasPointerDown(e: ReactMouseEvent<HTMLCanvasElement>) {
    const canvas = psCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;

    // Hit test top-to-bottom
    const hit = [...doc.layers]
      .reverse()
      .find(
        (l) =>
          l.visible &&
          px >= l.x &&
          px <= l.x + l.width &&
          py >= l.y &&
          py <= l.y + l.height
      );
    if (hit) {
      setSelectedLayerId(hit.id);
      if (!hit.locked) {
        setDraggingLayer({
          id: hit.id,
          startX: px,
          startY: py,
          origX: hit.x,
          origY: hit.y,
        });
      }
    }
  }

  function handlePsCanvasPointerMove(e: ReactMouseEvent<HTMLCanvasElement>) {
    if (!draggingLayer) return;
    const canvas = psCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const dx = px - draggingLayer.startX;
    const dy = py - draggingLayer.startY;
    setDoc((prev) => ({
      ...prev,
      layers: prev.layers.map((l) =>
        l.id === draggingLayer.id
          ? {
              ...l,
              x: Math.max(0, Math.min(95, Math.round((draggingLayer.origX + dx) * 10) / 10)),
              y: Math.max(0, Math.min(95, Math.round((draggingLayer.origY + dy) * 10) / 10)),
            }
          : l
      ),
    }));
  }

  function handlePsCanvasPointerUp() {
    setDraggingLayer(null);
  }

  function exportPhotoshopPng(attachToPost: boolean) {
    renderPhotoshopCanvas(false);
    const canvas = psCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    renderPhotoshopCanvas(true);
    if (attachToPost) {
      onAttachMedia(dataUrl, `${activeFormat.label} (${activeFormat.width}×${activeFormat.height})`);
      onShowToast('Attached Photoshop Canvas design to your Social Post!', 'success');
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${workspaceId}-${activeFormat.id}-post.png`;
      a.click();
      onShowToast('Exported high-res PNG from Post Studio.', 'success');
    }
  }

  // --- Excalidraw Whiteboard Mode State ---
  const [exTool, setExTool] = useState<ExcalidrawTool>('rect');
  const [exStrokeColor, setExStrokeColor] = useState('#1E293B');
  const [exFillColor, setExFillColor] = useState('#DBEAFE');
  const [exStrokeWidth, setExStrokeWidth] = useState(2);
  const [exShowGrid, setExShowGrid] = useState(true);
  const [exSceneKey, setExSceneKey] = useState('social-campaign-board');
  const [exElements, setExElements] = useState<ExcalidrawElement[]>([
    {
      id: 'ex-init-1',
      type: 'rect',
      x: 60,
      y: 50,
      width: 240,
      height: 110,
      strokeColor: '#1D4ED8',
      backgroundColor: '#DBEAFE',
      strokeWidth: 2,
    },
    {
      id: 'ex-init-2',
      type: 'text',
      x: 85,
      y: 92,
      width: 190,
      height: 30,
      strokeColor: '#1E293B',
      backgroundColor: 'transparent',
      strokeWidth: 2,
      text: 'Hook -> Demo -> Book CTA',
    },
    {
      id: 'ex-init-3',
      type: 'arrow',
      x: 310,
      y: 105,
      width: 110,
      height: 0,
      strokeColor: '#059669',
      backgroundColor: 'transparent',
      strokeWidth: 3,
    },
    {
      id: 'ex-init-4',
      type: 'diamond',
      x: 430,
      y: 50,
      width: 170,
      height: 110,
      strokeColor: '#7C3AED',
      backgroundColor: '#EDE9FE',
      strokeWidth: 2,
    },
  ]);
  const [exDraft, setExDraft] = useState<ExcalidrawElement | null>(null);
  const [exHistory, setExHistory] = useState<ExcalidrawElement[][]>([]);
  const [exTextInput, setExTextInput] = useState('Instant WhatsApp Booking');
  const [exSyncStatus, setExSyncStatus] = useState<'local' | 'synced'>('local');

  const exCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Load saved Excalidraw scene for active workspace
  useEffect(() => {
    let active = true;
    async function loadScene() {
      try {
        const res = await fetch(
          `/api/workspace/excalidraw/${encodeURIComponent(exSceneKey)}?tenant_id=${encodeURIComponent(workspaceId)}`,
          { headers: getWorkspaceAuthHeaders(workspaceId) }
        );
        if (res.ok && active) {
          const json = await res.json();
          const els = json?.scene?.elements;
          if (Array.isArray(els) && els.length > 0) {
            setExElements(els);
            setExSyncStatus('synced');
            return;
          }
        }
      } catch {
        // fallback to localStorage
      }
      try {
        const raw = localStorage.getItem(getLocalSceneKey(workspaceId, exSceneKey));
        if (raw && active) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.elements)) {
            setExElements(parsed.elements);
          }
        }
      } catch {
        // ignore
      }
    }
    loadScene();
    return () => {
      active = false;
    };
  }, [workspaceId, exSceneKey]);

  const drawExcalidraw = useCallback(() => {
    const canvas = exCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    if (exShowGrid) {
      ctx.save();
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
      ctx.restore();
    }

    const all = exDraft ? [...exElements, exDraft] : exElements;
    for (const el of all) {
      ctx.save();
      ctx.strokeStyle = el.strokeColor;
      ctx.fillStyle = el.backgroundColor;
      ctx.lineWidth = el.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (el.type === 'pen' && el.points && el.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(el.points[0].x, el.points[0].y);
        for (let i = 1; i < el.points.length; i += 1) {
          ctx.lineTo(el.points[i].x, el.points[i].y);
        }
        ctx.stroke();
      } else if (el.type === 'rect') {
        if (el.backgroundColor !== 'transparent') {
          ctx.fillRect(el.x, el.y, el.width, el.height);
        }
        ctx.strokeRect(el.x, el.y, el.width, el.height);
      } else if (el.type === 'diamond') {
        const cx = el.x + el.width / 2;
        const cy = el.y + el.height / 2;
        ctx.beginPath();
        ctx.moveTo(cx, el.y);
        ctx.lineTo(el.x + el.width, cy);
        ctx.lineTo(cx, el.y + el.height);
        ctx.lineTo(el.x, cy);
        ctx.closePath();
        if (el.backgroundColor !== 'transparent') ctx.fill();
        ctx.stroke();
      } else if (el.type === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(
          el.x + el.width / 2,
          el.y + el.height / 2,
          Math.abs(el.width / 2),
          Math.abs(el.height / 2),
          0,
          0,
          Math.PI * 2
        );
        if (el.backgroundColor !== 'transparent') ctx.fill();
        ctx.stroke();
      } else if (el.type === 'line' || el.type === 'arrow') {
        const x2 = el.x + el.width;
        const y2 = el.y + el.height;
        ctx.beginPath();
        ctx.moveTo(el.x, el.y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (el.type === 'arrow') {
          const angle = Math.atan2(y2 - el.y, x2 - el.x);
          const headLen = 12;
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(
            x2 - headLen * Math.cos(angle - Math.PI / 6),
            y2 - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.moveTo(x2, y2);
          ctx.lineTo(
            x2 - headLen * Math.cos(angle + Math.PI / 6),
            y2 - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.stroke();
        }
      } else if (el.type === 'text' && el.text) {
        ctx.font = '600 18px Inter, sans-serif';
        ctx.fillStyle = el.strokeColor;
        ctx.textBaseline = 'top';
        ctx.fillText(el.text, el.x, el.y);
      }
      ctx.restore();
    }
  }, [exDraft, exElements, exShowGrid]);

  useEffect(() => {
    if (studioMode === 'excalidraw') {
      drawExcalidraw();
    }
  }, [studioMode, drawExcalidraw]);

  function getExCoords(e: ReactMouseEvent<HTMLCanvasElement>) {
    const canvas = exCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function handleExPointerDown(e: ReactMouseEvent<HTMLCanvasElement>) {
    if (exTool === 'select') return;
    const { x, y } = getExCoords(e);
    if (exTool === 'text') {
      const label = exTextInput.trim() || 'Note';
      const el: ExcalidrawElement = {
        id: `ex-${Date.now()}`,
        type: 'text',
        x,
        y,
        width: label.length * 10,
        height: 24,
        strokeColor: exStrokeColor,
        backgroundColor: 'transparent',
        strokeWidth: exStrokeWidth,
        text: label,
      };
      setExHistory((h) => [...h.slice(-20), exElements]);
      setExElements((prev) => [...prev, el]);
      return;
    }
    setExDraft({
      id: `ex-${Date.now()}`,
      type: exTool,
      x,
      y,
      width: 0,
      height: 0,
      strokeColor: exStrokeColor,
      backgroundColor: exTool === 'pen' || exTool === 'line' || exTool === 'arrow' ? 'transparent' : exFillColor,
      strokeWidth: exStrokeWidth,
      points: exTool === 'pen' ? [{ x, y }] : undefined,
    });
  }

  function handleExPointerMove(e: ReactMouseEvent<HTMLCanvasElement>) {
    if (!exDraft) return;
    const { x, y } = getExCoords(e);
    if (exDraft.type === 'pen') {
      setExDraft({
        ...exDraft,
        points: [...(exDraft.points || []), { x, y }],
      });
    } else {
      setExDraft({
        ...exDraft,
        width: x - exDraft.x,
        height: y - exDraft.y,
      });
    }
  }

  function handleExPointerUp() {
    if (!exDraft) return;
    setExHistory((h) => [...h.slice(-20), exElements]);
    setExElements((prev) => [...prev, exDraft]);
    setExDraft(null);
  }

  async function handleSaveExcalidrawScene() {
    const payload = {
      type: 'excalidraw',
      version: 2,
      source: 'omnivoice-post-studio',
      elements: exElements,
    };
    try {
      localStorage.setItem(getLocalSceneKey(workspaceId, exSceneKey), JSON.stringify(payload));
    } catch {
      // ignore storage quota
    }
    try {
      const res = await fetch(
        `/api/workspace/excalidraw/${encodeURIComponent(exSceneKey)}?tenant_id=${encodeURIComponent(workspaceId)}`,
        {
          method: 'PUT',
          headers: getWorkspaceAuthHeaders(workspaceId, true),
          body: JSON.stringify({
            tenant_id: workspaceId,
            title: `${workspaceName} · ${exSceneKey}`,
            elements: exElements,
            app_state: { showGrid: exShowGrid },
          }),
        }
      );
      if (res.ok) {
        setExSyncStatus('synced');
        onShowToast(`Saved Excalidraw scene "${exSceneKey}" to workspace.`, 'success');
        return;
      }
    } catch {
      // offline fallback
    }
    setExSyncStatus('local');
    onShowToast(`Saved Excalidraw scene "${exSceneKey}" locally (${exElements.length} elements).`, 'success');
  }

  function handleExportExcalidrawJson() {
    const payload = {
      type: 'excalidraw',
      version: 2,
      source: 'omnivoice-post-studio',
      elements: exElements,
      appState: { viewBackgroundColor: '#ffffff' },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workspaceId}-${exSceneKey}.excalidraw.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Exported .excalidraw.json file.', 'info');
  }

  function handleImportExcalidrawJson(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (Array.isArray(parsed.elements)) {
          setExHistory((h) => [...h.slice(-20), exElements]);
          setExElements(parsed.elements);
          onShowToast(`Imported ${parsed.elements.length} Excalidraw elements.`, 'success');
        } else {
          onShowToast('Invalid Excalidraw JSON file.', 'warning');
        }
      } catch {
        onShowToast('Could not parse Excalidraw JSON.', 'warning');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleAttachExcalidrawPng() {
    const canvas = exCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    onAttachMedia(dataUrl, `Excalidraw Diagram (${exElements.length} elements)`);
    onShowToast('Attached Excalidraw diagram to your Social Post!', 'success');
  }

  return (
    <BoardTrayCard
      title="Create & Design Post Studio"
      description="Photoshop-style layered canvas, filters & templates + Excalidraw whiteboard mode"
      icon={Palette}
      iconTone="purple"
      bodyVariant="tray"
      action={
        <ToggleGroup
          variant="outline"
          size="sm"
          value={[studioMode]}
          onValueChange={(vals) => {
            if (vals[0]) setStudioMode(vals[0] as StudioMode);
          }}
        >
          <ToggleGroupItem value="photoshop">
            <Layers className="size-3.5" aria-hidden="true" />
            Photoshop Canvas
          </ToggleGroupItem>
          <ToggleGroupItem value="excalidraw">
            <Pen className="size-3.5" aria-hidden="true" />
            Excalidraw Whiteboard
          </ToggleGroupItem>
        </ToggleGroup>
      }
    >
      {studioMode === 'photoshop' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Templates, Layers & Upload */}
          <BoardInnerCard className="flex flex-col gap-3 p-3.5 text-xs lg:col-span-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Templates &amp; Presets
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={handleUndo}
                  disabled={history.length === 0}
                  title="Undo"
                >
                  <Undo2 className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  title="Redo"
                >
                  <Redo2 className="size-3" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {STUDIO_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="size-4 rounded border border-border"
                      style={{
                        background: `linear-gradient(135deg, ${tpl.bgColorA}, ${tpl.bgColorB})`,
                      }}
                    />
                    <span className="font-medium text-foreground">{tpl.name}</span>
                  </div>
                  <Badge variant="secondary" className="font-mono text-[9px]">
                    {tpl.badge}
                  </Badge>
                </button>
              ))}
            </div>

            <Field>
              <FieldLabel htmlFor="studio-format">Canvas Format</FieldLabel>
              <Select
                value={doc.formatId}
                onValueChange={(val) => {
                  if (val) commitDoc((prev) => ({ ...prev, formatId: val }));
                }}
              >
                <SelectTrigger id="studio-format" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {STUDIO_FORMAT_PRESETS.map((preset) => (
                      <SelectItem key={preset.id} value={preset.id}>
                        {preset.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <div className="flex flex-wrap gap-1.5">
              <Button type="button" variant="outline" size="xs" onClick={addTextLayer}>
                <Type className="size-3" aria-hidden="true" />
                Add Text
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={() => addShapeLayer('pill')}>
                <Square className="size-3" aria-hidden="true" />
                Add Pill
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={() => addShapeLayer('circle')}>
                <Circle className="size-3" aria-hidden="true" />
                Add Circle
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium hover:bg-muted/50">
                <ImageIcon className="size-3" aria-hidden="true" />
                Image
                <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Layers ({doc.layers.length})
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                {[...doc.layers].reverse().map((layer) => {
                  const isSelected = layer.id === selectedLayerId;
                  return (
                    <div
                      key={layer.id}
                      onClick={() => setSelectedLayerId(layer.id)}
                      className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-md border px-2 py-1.5 text-[11px] ${
                        isSelected
                          ? 'border-brand bg-brand/10 font-semibold text-foreground'
                          : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                      }`}
                    >
                      <span className="truncate">{layer.name}</span>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDoc((prev) => ({
                              ...prev,
                              layers: prev.layers.map((l) =>
                                l.id === layer.id ? { ...l, visible: !l.visible } : l
                              ),
                            }));
                          }}
                          className="rounded p-1 hover:bg-muted"
                          title="Toggle visibility"
                        >
                          {layer.visible ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            moveLayer(layer.id, 1);
                          }}
                          className="rounded p-1 text-[10px] hover:bg-muted"
                          title="Bring forward"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            moveLayer(layer.id, -1);
                          }}
                          className="rounded p-1 text-[10px] hover:bg-muted"
                          title="Send backward"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteLayer(layer.id);
                          }}
                          className="rounded p-1 text-destructive hover:bg-destructive/10"
                          title="Delete layer"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </BoardInnerCard>

          {/* Center: Live Interactive Canvas */}
          <BoardInnerCard className="flex flex-col items-center justify-between gap-3 p-3.5 lg:col-span-5">
            <div className="flex w-full items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                <span>
                  {activeFormat.width} × {activeFormat.height} px
                </span>
                <span>·</span>
                <span>Drag layers on canvas</span>
              </div>
              <Button
                type="button"
                variant={showSafeZone ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setShowSafeZone((v) => !v)}
              >
                Safe Zone {showSafeZone ? 'On' : 'Off'}
              </Button>
            </div>

            <div className="flex w-full items-center justify-center rounded-xl border border-border bg-muted/40 p-3">
              <canvas
                ref={psCanvasRef}
                onMouseDown={handlePsCanvasPointerDown}
                onMouseMove={handlePsCanvasPointerMove}
                onMouseUp={handlePsCanvasPointerUp}
                onMouseLeave={handlePsCanvasPointerUp}
                className="max-h-[420px] max-w-full cursor-move rounded-lg border border-border shadow-md"
                style={{
                  aspectRatio: `${activeFormat.width} / ${activeFormat.height}`,
                }}
              />
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="outline" size="xs" onClick={() => exportPhotoshopPng(false)}>
                <Download className="size-3.5" aria-hidden="true" />
                Export PNG
              </Button>
              <BoardPillAction
                variant="primary"
                size="sm"
                leadingIcon={Sparkles}
                onClick={() => exportPhotoshopPng(true)}
              >
                Attach Design to Post
              </BoardPillAction>
            </div>
          </BoardInnerCard>

          {/* Right: Layer Inspector & Photoshop Filters */}
          <BoardInnerCard className="flex flex-col gap-3 p-3.5 text-xs lg:col-span-3">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Sliders className="size-3.5" aria-hidden="true" />
              Inspector &amp; Filters
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Field>
                <FieldLabel>BG Start</FieldLabel>
                <Input
                  type="color"
                  value={doc.bgColorA}
                  onChange={(e) => setDoc((p) => ({ ...p, bgColorA: e.target.value }))}
                  className="h-8 p-1"
                />
              </Field>
              <Field>
                <FieldLabel>BG End</FieldLabel>
                <Input
                  type="color"
                  value={doc.bgColorB}
                  onChange={(e) => setDoc((p) => ({ ...p, bgColorB: e.target.value }))}
                  className="h-8 p-1"
                />
              </Field>
            </div>

            {selectedLayer ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2.5">
                <div className="font-semibold text-foreground">{selectedLayer.name}</div>
                {selectedLayer.kind === 'text' && (
                  <>
                    <Input
                      value={selectedLayer.text || ''}
                      onChange={(e) => updateSelectedLayer({ text: e.target.value })}
                      placeholder="Layer text"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Field>
                        <FieldLabel>Size (px)</FieldLabel>
                        <Input
                          type="number"
                          min={12}
                          max={120}
                          value={selectedLayer.fontSize || 36}
                          onChange={(e) => updateSelectedLayer({ fontSize: Number(e.target.value) || 24 })}
                        />
                      </Field>
                      <Field>
                        <FieldLabel>Color</FieldLabel>
                        <Input
                          type="color"
                          value={selectedLayer.color || '#FFFFFF'}
                          onChange={(e) => updateSelectedLayer({ color: e.target.value })}
                          className="h-8 p-1"
                        />
                      </Field>
                    </div>
                  </>
                )}
                {selectedLayer.kind === 'shape' && (
                  <Field>
                    <FieldLabel>Fill Color</FieldLabel>
                    <Input
                      type="color"
                      value={selectedLayer.fillColor || '#3B82F6'}
                      onChange={(e) => updateSelectedLayer({ fillColor: e.target.value })}
                      className="h-8 p-1"
                    />
                  </Field>
                )}
                <Field>
                  <FieldLabel>Opacity ({selectedLayer.opacity}%)</FieldLabel>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={selectedLayer.opacity}
                    onChange={(e) => updateSelectedLayer({ opacity: Number(e.target.value) })}
                    className="w-full"
                  />
                </Field>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
                Click a layer on the canvas or in the stack to edit properties.
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase text-muted-foreground">
                  Photoshop Filters
                </span>
                <button
                  type="button"
                  onClick={() => setDoc((p) => ({ ...p, filters: { ...DEFAULT_FILTERS } }))}
                  className="text-[10px] text-brand hover:underline"
                >
                  Reset
                </button>
              </div>
              {(
                [
                  ['Brightness', 'brightness', 50, 150],
                  ['Contrast', 'contrast', 50, 150],
                  ['Saturation', 'saturate', 0, 200],
                  ['Vignette', 'vignette', 0, 100],
                  ['Sepia', 'sepia', 0, 100],
                  ['Blur', 'blur', 0, 10],
                ] as const
              ).map(([label, key, min, max]) => (
                <label key={key} className="flex flex-col gap-0.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-mono text-foreground">{doc.filters[key]}</span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={doc.filters[key]}
                    onChange={(e) =>
                      setDoc((p) => ({
                        ...p,
                        filters: { ...p.filters, [key]: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              ))}
            </div>
          </BoardInnerCard>
        </div>
      ) : (
        /* EXCALIDRAW WHITEBOARD & DIAGRAM MODE */
        <BoardInnerCard className="flex flex-col gap-3 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['select', MousePointer, 'Select'],
                  ['pen', Pen, 'Pen'],
                  ['rect', Square, 'Rectangle'],
                  ['diamond', Diamond, 'Diamond'],
                  ['ellipse', Circle, 'Ellipse'],
                  ['arrow', ArrowUpRight, 'Arrow'],
                  ['line', Minus, 'Line'],
                  ['text', Type, 'Text'],
                ] as const
              ).map(([toolKey, Icon, label]) => (
                <Button
                  key={toolKey}
                  type="button"
                  variant={exTool === toolKey ? 'default' : 'outline'}
                  size="xs"
                  onClick={() => setExTool(toolKey)}
                  title={label}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{label}</span>
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={exSyncStatus === 'synced' ? 'success' : 'secondary'} className="font-mono text-[10px]">
                {exSyncStatus === 'synced' ? 'Workspace Synced' : 'Local Draft'}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  if (exHistory.length === 0) return;
                  const prev = exHistory[exHistory.length - 1];
                  setExHistory((h) => h.slice(0, -1));
                  setExElements(prev);
                }}
                disabled={exHistory.length === 0}
              >
                <Undo2 className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant={exShowGrid ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setExShowGrid((g) => !g)}
              >
                <Grid className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setExHistory((h) => [...h.slice(-20), exElements]);
                  setExElements([]);
                }}
              >
                <Eraser className="size-3.5" />
                Clear
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 p-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Stroke</span>
              <Input
                type="color"
                value={exStrokeColor}
                onChange={(e) => setExStrokeColor(e.target.value)}
                className="h-7 w-10 p-0.5"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Fill</span>
              <Input
                type="color"
                value={exFillColor}
                onChange={(e) => setExFillColor(e.target.value)}
                className="h-7 w-10 p-0.5"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Width</span>
              <Select value={String(exStrokeWidth)} onValueChange={(v) => v && setExStrokeWidth(Number(v))}>
                <SelectTrigger className="h-7 w-20 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="1">1 px</SelectItem>
                    <SelectItem value="2">2 px</SelectItem>
                    <SelectItem value="4">4 px</SelectItem>
                    <SelectItem value="6">6 px</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-[180px] flex-1 items-center gap-1.5">
              <span className="text-muted-foreground">Text</span>
              <Input
                value={exTextInput}
                onChange={(e) => setExTextInput(e.target.value)}
                placeholder="Click canvas with Text tool"
                className="h-7 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Scene</span>
              <Input
                value={exSceneKey}
                onChange={(e) => setExSceneKey(e.target.value.replace(/[^a-zA-Z0-9_-]/g, '-'))}
                className="h-7 w-36 font-mono text-[11px]"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-white shadow-inner">
            <canvas
              ref={exCanvasRef}
              width={960}
              height={460}
              onMouseDown={handleExPointerDown}
              onMouseMove={handleExPointerMove}
              onMouseUp={handleExPointerUp}
              onMouseLeave={handleExPointerUp}
              className="h-[360px] w-full cursor-crosshair"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="xs" onClick={handleSaveExcalidrawScene}>
                <Save className="size-3.5" aria-hidden="true" />
                Save Scene
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={handleExportExcalidrawJson}>
                <Download className="size-3.5" aria-hidden="true" />
                Export .excalidraw
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-muted/50">
                <Upload className="size-3.5" aria-hidden="true" />
                Import .excalidraw
                <input type="file" accept=".json,.excalidraw" className="hidden" onChange={handleImportExcalidrawJson} />
              </label>
            </div>
            <BoardPillAction
              variant="primary"
              size="sm"
              leadingIcon={Check}
              onClick={handleAttachExcalidrawPng}
            >
              Attach Diagram to Post
            </BoardPillAction>
          </div>
        </BoardInnerCard>
      )}
    </BoardTrayCard>
  );
}
