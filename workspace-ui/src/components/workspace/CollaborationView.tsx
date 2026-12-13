import { FormEvent, MouseEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Download,
  FileText,
  PenTool,
  Plus,
  RotateCcw,
  Save,
  Square,
  Trash2,
  Type,
} from 'lucide-react';
import { ToastType } from '../../types/omnibook';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import { WorkspaceTenant } from '../../types/workspace';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardTrayCard,
} from './BoardSurface';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

export interface CollaborationViewProps {
  workspace: WorkspaceTenant;
  onShowToast?: (msg: string, type?: ToastType) => void;
}

type DrawTool = 'pen' | 'rect' | 'circle' | 'arrow' | 'text';

interface DrawElement {
  id: string;
  tool: DrawTool;
  color: string;
  strokeWidth: number;
  points?: Array<{ x: number; y: number }>;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
}

interface MeetingNote {
  id: string;
  title: string;
  attendees: string;
  date: string;
  content: string;
}

const COLORS = ['#0F172A', '#2563EB', '#10B981', '#D97706', '#EF4444', '#7C3AED'];

const STARTER_ELEMENTS: DrawElement[] = [
  { id: 'el-1', tool: 'rect', color: '#2563EB', strokeWidth: 2, x1: 44, y1: 60, x2: 204, y2: 130 },
  { id: 'el-2', tool: 'text', color: '#0F172A', strokeWidth: 2, x1: 64, y1: 100, text: 'Inbound Voice / IG' },
  { id: 'el-3', tool: 'arrow', color: '#2563EB', strokeWidth: 2, x1: 210, y1: 95, x2: 290, y2: 95 },
  { id: 'el-4', tool: 'rect', color: '#7C3AED', strokeWidth: 2, x1: 296, y1: 60, x2: 476, y2: 130 },
  { id: 'el-5', tool: 'text', color: '#0F172A', strokeWidth: 2, x1: 318, y1: 100, text: 'OmniVoice AI (<500ms)' },
  { id: 'el-6', tool: 'arrow', color: '#10B981', strokeWidth: 2, x1: 482, y1: 95, x2: 562, y2: 95 },
  { id: 'el-7', tool: 'rect', color: '#10B981', strokeWidth: 2, x1: 568, y1: 60, x2: 740, y2: 130 },
  { id: 'el-8', tool: 'text', color: '#0F172A', strokeWidth: 2, x1: 584, y1: 100, text: 'Calendar + WhatsApp' },
];

export function CollaborationView({ workspace, onShowToast }: CollaborationViewProps) {
  const [activeTab, setActiveTab] = useState<'whiteboard' | 'notes'>('whiteboard');

  // Excalidraw-style whiteboard state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState<string>('#2563EB');
  const [strokeWidth, setStrokeWidth] = useState<number>(2);
  const [elements, setElements] = useState<DrawElement[]>([]);
  const [draftElement, setDraftElement] = useState<DrawElement | null>(null);
  const [textDraft, setTextDraft] = useState('Booking Flow');
  const [isDrawing, setIsDrawing] = useState(false);

  // Meeting Notes state (loaded strictly from tenant DB)
  const [notes, setNotes] = useState<MeetingNote[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string>('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteAttendees, setNoteAttendees] = useState('');
  const [noteContent, setNoteContent] = useState('');

  const notify = (msg: string, type: ToastType = 'info') => {
    onShowToast?.(msg, type);
  };

  useEffect(() => {
    let active = true;
    const headers = getWorkspaceAuthHeaders(workspace.id);
    fetch(`/api/workspace/collaboration/notes?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.notes)) return;
        const mapped: MeetingNote[] = data.notes.map((n: Record<string, unknown>, idx: number) => ({
          id: String(n.id ?? `remote-note-${idx}`),
          title: String(n.title ?? 'Meeting Note'),
          attendees: String(n.attendees ?? 'Workspace Team'),
          date: String(n.date ?? n.updated_at ?? 'Synced'),
          content: String(n.content ?? ''),
        }));
        setNotes(mapped);
        setSelectedNoteId(mapped[0]?.id ?? '');
      })
      .catch(() => {});

    fetch(`/api/workspace/collaboration/whiteboard?tenant_id=${encodeURIComponent(workspace.id)}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.scene || !Array.isArray(data.scene.elements)) return;
        setElements(data.scene.elements as DrawElement[]);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [workspace.id]);

  // Redraw canvas whenever elements or draftElement change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Subtle Excalidraw-style dot grid
    ctx.fillStyle = '#E2E8F0';
    for (let x = 20; x < canvas.width; x += 24) {
      for (let y = 20; y < canvas.height; y += 24) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    const all = draftElement ? [...elements, draftElement] : elements;
    for (const el of all) {
      ctx.strokeStyle = el.color;
      ctx.fillStyle = el.color;
      ctx.lineWidth = el.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (el.tool === 'pen' && el.points && el.points.length > 0) {
        ctx.beginPath();
        ctx.moveTo(el.points[0].x, el.points[0].y);
        for (let i = 1; i < el.points.length; i++) {
          ctx.lineTo(el.points[i].x, el.points[i].y);
        }
        ctx.stroke();
      } else if (
        el.tool === 'rect' &&
        el.x1 !== undefined &&
        el.y1 !== undefined &&
        el.x2 !== undefined &&
        el.y2 !== undefined
      ) {
        ctx.strokeRect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
      } else if (
        el.tool === 'circle' &&
        el.x1 !== undefined &&
        el.y1 !== undefined &&
        el.x2 !== undefined &&
        el.y2 !== undefined
      ) {
        const rx = Math.abs(el.x2 - el.x1) / 2;
        const ry = Math.abs(el.y2 - el.y1) / 2;
        const cx = (el.x1 + el.x2) / 2;
        const cy = (el.y1 + el.y2) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(2, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (
        el.tool === 'arrow' &&
        el.x1 !== undefined &&
        el.y1 !== undefined &&
        el.x2 !== undefined &&
        el.y2 !== undefined
      ) {
        ctx.beginPath();
        ctx.moveTo(el.x1, el.y1);
        ctx.lineTo(el.x2, el.y2);
        ctx.stroke();

        const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
        const headLen = 10;
        ctx.beginPath();
        ctx.moveTo(el.x2, el.y2);
        ctx.lineTo(
          el.x2 - headLen * Math.cos(angle - Math.PI / 6),
          el.y2 - headLen * Math.sin(angle - Math.PI / 6)
        );
        ctx.moveTo(el.x2, el.y2);
        ctx.lineTo(
          el.x2 - headLen * Math.cos(angle + Math.PI / 6),
          el.y2 - headLen * Math.sin(angle + Math.PI / 6)
        );
        ctx.stroke();
      } else if (el.tool === 'text' && el.x1 !== undefined && el.y1 !== undefined && el.text) {
        ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif';
        ctx.fillText(el.text, el.x1, el.y1);
      }
    }
  }, [elements, draftElement]);

  function getCanvasCoords(e: MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(e: MouseEvent<HTMLCanvasElement>) {
    const { x, y } = getCanvasCoords(e);
    if (tool === 'text') {
      const label = textDraft.trim() || 'Note';
      setElements((prev) => [
        ...prev,
        { id: `el-${Date.now()}`, tool: 'text', color, strokeWidth, x1: x, y1: y, text: label },
      ]);
      return;
    }
    setIsDrawing(true);
    if (tool === 'pen') {
      setDraftElement({
        id: `el-${Date.now()}`,
        tool: 'pen',
        color,
        strokeWidth,
        points: [{ x, y }],
      });
    } else {
      setDraftElement({
        id: `el-${Date.now()}`,
        tool,
        color,
        strokeWidth,
        x1: x,
        y1: y,
        x2: x,
        y2: y,
      });
    }
  }

  function handlePointerMove(e: MouseEvent<HTMLCanvasElement>) {
    if (!isDrawing || !draftElement) return;
    const { x, y } = getCanvasCoords(e);
    if (draftElement.tool === 'pen') {
      setDraftElement({
        ...draftElement,
        points: [...(draftElement.points || []), { x, y }],
      });
    } else {
      setDraftElement({
        ...draftElement,
        x2: x,
        y2: y,
      });
    }
  }

  function handlePointerUp() {
    if (!isDrawing || !draftElement) return;
    setElements((prev) => [...prev, draftElement]);
    setDraftElement(null);
    setIsDrawing(false);
  }

  async function handleSaveWhiteboard() {
    try {
      await fetch(`/api/workspace/collaboration/whiteboard?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          scene_key: 'workspace-default',
          title: `${workspace.name} Whiteboard`,
          elements: elements as unknown as Record<string, unknown>[],
        }),
      });
    } catch {
      // Offline fallback
    }
    notify(`Saved whiteboard scene (${elements.length} elements).`, 'success');
  }

  function handleExportSceneJson() {
    const blob = new Blob([JSON.stringify({ type: 'excalidraw', elements }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workspace.id}-whiteboard.excalidraw.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported Excalidraw scene JSON.', 'info');
  }

  async function handleSaveNote(e: FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) {
      notify('Enter a meeting title and notes.', 'warning');
      return;
    }

    const newNote: MeetingNote = {
      id: `note-${Date.now()}`,
      title: noteTitle.trim(),
      attendees: noteAttendees.trim() || 'Workspace Team',
      date: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      }),
      content: noteContent.trim(),
    };

    setNotes((prev) => [newNote, ...prev]);
    setSelectedNoteId(newNote.id);
    setNoteTitle('');
    setNoteAttendees('');
    setNoteContent('');

    try {
      const res = await fetch(`/api/workspace/collaboration/notes?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          ...newNote,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.note?.id) {
          setNotes((prev) =>
            prev.map((n) => (n.id === newNote.id ? { ...n, id: String(json.note.id) } : n))
          );
          setSelectedNoteId(String(json.note.id));
        }
      }
    } catch {
      // Offline fallback
    }

    notify(`Saved meeting note "${newNote.title}".`, 'success');
  }

  const activeNote = notes.find((n) => n.id === selectedNoteId) ?? notes[0] ?? null;

  return (
    <Tabs
      value={activeTab}
      onValueChange={(val) => {
        if (val) setActiveTab(val as 'whiteboard' | 'notes');
      }}
      className="flex flex-col gap-6"
    >
      <BoardSectionHeader
        title="Collaboration Studio"
        description="Interactive Excalidraw-style whiteboard canvas and team meeting notes."
        actions={
          <TabsList>
            <TabsTrigger value="whiteboard">
              <PenTool aria-hidden="true" />
              Excalidraw Canvas
            </TabsTrigger>
            <TabsTrigger value="notes">
              <FileText aria-hidden="true" />
              Meeting Notes ({notes.length})
            </TabsTrigger>
          </TabsList>
        }
      />

      {/* TAB 1: INTERACTIVE WHITEBOARD */}
      <TabsContent value="whiteboard" className="mt-0 flex flex-col gap-4">
        <BoardTrayCard
          title="Excalidraw-Style Whiteboard"
          description="Sketch workflows, customer journeys, and campaign diagrams"
          icon={PenTool}
          iconTone="purple"
          bodyVariant="tray"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setElements((prev) => prev.slice(0, -1))}
                disabled={elements.length === 0}
              >
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                Undo
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setElements([])}
              >
                <Trash2 data-icon="inline-start" aria-hidden="true" />
                Clear
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={handleExportSceneJson}>
                <Download data-icon="inline-start" aria-hidden="true" />
                Export JSON
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  const shareUrl = `${window.location.origin}/workspace?section=collaboration&tenant=${encodeURIComponent(workspace.id)}`;
                  navigator.clipboard?.writeText(shareUrl).catch(() => {});
                  notify('Copied meeting whiteboard share link to clipboard.', 'success');
                }}
              >
                Share to Meeting
              </Button>
              <BoardPillAction
                variant="primary"
                size="sm"
                leadingIcon={Save}
                onClick={handleSaveWhiteboard}
              >
                Save Scene
              </BoardPillAction>
            </div>
          }
        >
          <BoardInnerCard className="flex flex-col gap-3 p-3.5">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: PenTool },
                    { id: 'rect', label: 'Box', icon: Square },
                    { id: 'circle', label: 'Circle', icon: Circle },
                    { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
                    { id: 'text', label: 'Text', icon: Type },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      variant={tool === item.id ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => setTool(item.id)}
                    >
                      <Icon data-icon="inline-start" aria-hidden="true" />
                      {item.label}
                    </Button>
                  );
                })}
                {tool === 'text' && (
                  <Input
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    placeholder="Text label..."
                    className="h-7 w-36 text-xs"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Color ${c}`}
                      onClick={() => setColor(c)}
                      className={`size-5 rounded-full border-2 transition-transform ${
                        color === c ? 'scale-110 border-foreground' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {[2, 4, 6].map((w) => (
                    <Button
                      key={w}
                      type="button"
                      variant={strokeWidth === w ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => setStrokeWidth(w)}
                    >
                      {w}px
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            {/* Canvas */}
            <div className="overflow-hidden rounded-xl border border-border bg-white">
              <canvas
                ref={canvasRef}
                width={900}
                height={420}
                onMouseDown={handlePointerDown}
                onMouseMove={handlePointerMove}
                onMouseUp={handlePointerUp}
                onMouseLeave={handlePointerUp}
                className="block h-[380px] w-full cursor-crosshair touch-none"
              />
            </div>
          </BoardInnerCard>
        </BoardTrayCard>
      </TabsContent>

      {/* TAB 2: MEETING NOTES */}
      <TabsContent value="notes" className="mt-0 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <BoardTrayCard
          title="New Meeting Note"
          description="Capture action items, owners, and decisions"
          icon={Plus}
          iconTone="info"
          bodyVariant="tray"
          className="lg:col-span-5"
        >
          <BoardInnerCard className="p-4 text-xs">
            <form onSubmit={handleSaveNote}>
              <FieldGroup className="gap-3">
                <Field>
                  <FieldLabel htmlFor="note-title">Meeting Title</FieldLabel>
                  <Input
                    id="note-title"
                    required
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="e.g., Weekly Conversion & Voice Latency Review"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="note-attendees">Attendees</FieldLabel>
                  <Input
                    id="note-attendees"
                    value={noteAttendees}
                    onChange={(e) => setNoteAttendees(e.target.value)}
                    placeholder="e.g., Founder, Marketing Lead, Receptionist"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="note-content">Notes &amp; Action Items</FieldLabel>
                  <Textarea
                    id="note-content"
                    required
                    rows={6}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="- Decisions made&#10;- Next sprint tasks&#10;- Follow-ups"
                  />
                </Field>
                <div className="flex justify-end">
                  <Button type="submit" size="sm">
                    <Save data-icon="inline-start" aria-hidden="true" />
                    Save Meeting Note
                  </Button>
                </div>
              </FieldGroup>
            </form>
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title={`Saved Meeting Notes (${notes.length})`}
          description="Click any note to read or delete"
          icon={FileText}
          iconTone="purple"
          bodyVariant="tray"
          className="lg:col-span-7"
        >
          <div className="flex flex-col gap-3">
            {notes.map((note) => {
              const isSelected = activeNote?.id === note.id;
              return (
                <BoardInnerCard
                  key={note.id}
                  className={`cursor-pointer p-3.5 text-xs transition-colors ${
                    isSelected ? 'border-brand/60 bg-brand/5' : ''
                  }`}
                  onClick={() => setSelectedNoteId(note.id)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-foreground">{note.title}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {note.date} · {note.attendees}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Saved
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={`Share ${note.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const link = `${window.location.origin}/workspace?section=collaboration&tenant=${encodeURIComponent(workspace.id)}&note=${encodeURIComponent(note.id)}`;
                          void navigator.clipboard?.writeText(link).catch(() => {});
                          notify(`Meeting share link copied for "${note.title}".`, 'success');
                        }}
                      >
                        <ArrowUpRight className="size-3.5 text-brand" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={`Delete ${note.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setNotes((prev) => prev.filter((n) => n.id !== note.id));
                          void fetch(
                            `/api/workspace/meeting-notes/${encodeURIComponent(note.id)}?tenant_id=${encodeURIComponent(workspace.id)}`,
                            {
                              method: 'DELETE',
                              headers: getWorkspaceAuthHeaders(workspace.id),
                            }
                          ).catch(() => {});
                          notify(`Deleted "${note.title}".`, 'info');
                        }}
                      >
                        <Trash2 className="size-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                    {note.content}
                  </pre>
                </BoardInnerCard>
              );
            })}
          </div>
        </BoardTrayCard>
      </TabsContent>
    </Tabs>
  );
}
