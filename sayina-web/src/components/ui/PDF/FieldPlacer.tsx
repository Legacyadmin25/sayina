'use client';
import { useState, useRef, useCallback, useEffect } from 'react';
import { Field, FieldType } from '@/lib/types/envelope';
import { cn } from '@/lib/utils';

// Default sizes per field type (tighter text/date heights fit scanned form rows cleanly)
const FIELD_DEFAULTS: Record<FieldType, { width: number; height: number; label: string }> = {
  signature: { width: 160, height: 50,  label: 'Signature' },
  initials:  { width: 76,  height: 40,  label: 'Initials'  },
  text:      { width: 160, height: 26,  label: 'Text'      },
  date:      { width: 120, height: 26,  label: 'Date'      },
  checkbox:  { width: 22,  height: 22,  label: 'Checkbox'  },
  dropdown:  { width: 160, height: 26,  label: 'Dropdown'  },
  stamp:     { width: 80,  height: 80,  label: 'Stamp'     },
};

const FIELD_COLOURS: Record<FieldType, string> = {
  signature: '#3B82F6',
  initials:  '#8B5CF6',
  text:      '#6B7280',
  date:      '#10B981',
  checkbox:  '#F59E0B',
  dropdown:  '#EC4899',
  stamp:     '#EF4444',
};

interface FieldPlacerProps {
  fields: Field[];
  onChange: (fields: Field[]) => void;
  currentPage: number;
  scale: number;
  activeTool: FieldType;
  activeSignerId: number;
  isPlacing: boolean;
  keepPlacing?: boolean;
  setIsPlacing: (isPlacing: boolean) => void;
  selectedFieldId?: string | null;
  onSelectField?: (id: string | null) => void;
}

export default function FieldPlacer({
  fields,
  onChange,
  currentPage,
  scale,
  activeTool,
  activeSignerId,
  isPlacing,
  keepPlacing = true,
  setIsPlacing,
  selectedFieldId: controlledSelectedFieldId,
  onSelectField,
}: FieldPlacerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [internalSelectedFieldId, setInternalSelectedFieldId] = useState<string | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);

  const selectedFieldId =
    controlledSelectedFieldId !== undefined ? controlledSelectedFieldId : internalSelectedFieldId;

  const setSelectedFieldId = useCallback(
    (id: string | null) => {
      if (controlledSelectedFieldId === undefined) {
        setInternalSelectedFieldId(id);
      }
      if (onSelectField) {
        onSelectField(id);
      }
    },
    [controlledSelectedFieldId, onSelectField]
  );

  // Clear selection when switching pages
  useEffect(() => {
    setSelectedFieldId(null);
    setEditingFieldId(null);
  }, [currentPage, setSelectedFieldId]);

  // Clamp coordinates within the visible PDF page bounds when known
  const clampPosition = useCallback(
    (x: number, y: number, width: number, height: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) {
        return { x: Math.max(0, x), y: Math.max(0, y) };
      }
      const maxX = Math.max(0, rect.width / scale - width);
      const maxY = Math.max(0, rect.height / scale - height);
      return {
        x: Math.min(Math.max(0, x), maxX),
        y: Math.min(Math.max(0, y), maxY),
      };
    },
    [scale]
  );

  // Keyboard shortcuts for selected field: Delete removes, Ctrl+D duplicates, Arrows nudge
  useEffect(() => {
    if (!selectedFieldId || editingFieldId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      const source = fields.find((f) => f.id === selectedFieldId);
      if (!source) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onChange(fields.filter((f) => f.id !== selectedFieldId));
        setSelectedFieldId(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const clamped = clampPosition(
          source.x,
          source.y + Math.max(28, source.height + 6),
          source.width,
          source.height
        );
        const duplicate: Field = {
          ...source,
          id: `field-${source.type}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          x: clamped.x,
          y: clamped.y,
        };
        onChange([...fields, duplicate]);
        setSelectedFieldId(duplicate.id);
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 8 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const clamped = clampPosition(source.x + dx, source.y + dy, source.width, source.height);
        onChange(fields.map((f) => (f.id === source.id ? { ...f, x: clamped.x, y: clamped.y } : f)));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedFieldId, editingFieldId, fields, onChange, clampPosition]);

  // ── Place a new field ONLY when clicking directly on empty PDF canvas ───────
  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== containerRef.current) return;

    if (!isPlacing) {
      setSelectedFieldId(null);
      setEditingFieldId(null);
      return;
    }

    const rect = containerRef.current.getBoundingClientRect();
    const clickX = (e.clientX - rect.left) / scale;
    const clickY = (e.clientY - rect.top) / scale;
    const defaults = FIELD_DEFAULTS[activeTool];

    const clamped = clampPosition(
      clickX - Math.min(20, defaults.width * 0.15),
      clickY - defaults.height / 2,
      defaults.width,
      defaults.height
    );

    const newField: Field = {
      id: `field-${activeTool}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      type: activeTool,
      x: clamped.x,
      y: clamped.y,
      width: defaults.width,
      height: defaults.height,
      page: currentPage,
      signerId: activeSignerId,
      label: defaults.label,
      required: true,
      options: activeTool === 'dropdown' ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
    };
    onChange([...fields, newField]);
    setSelectedFieldId(newField.id);
    if (!keepPlacing) {
      setIsPlacing(false);
    }
  };

  // ── Remove a field ───────────────────────────────────────────────────────────
  const removeField = (e: React.MouseEvent, fieldId: string) => {
    e.stopPropagation();
    onChange(fields.filter((f) => f.id !== fieldId));
    if (selectedFieldId === fieldId) setSelectedFieldId(null);
  };

  // ── Rename a field label ─────────────────────────────────────────────────────
  const renameField = (fieldId: string, label: string) => {
    onChange(fields.map((f) => (f.id === fieldId ? { ...f, label: label.trim() || f.type } : f)));
    setEditingFieldId(null);
  };

  return (
    <div
      ref={containerRef}
      className={cn('absolute inset-0 z-10', isPlacing ? 'cursor-crosshair' : '')}
      onClick={handleContainerClick}
    >
      {fields
        .filter((f) => f.page === currentPage)
        .map((field) => (
          <DraggableField
            key={field.id}
            field={field}
            scale={scale}
            isSelected={selectedFieldId === field.id}
            isEditing={editingFieldId === field.id}
            clampPosition={clampPosition}
            onSelect={() => setSelectedFieldId(field.id)}
            onStartEdit={() => {
              setSelectedFieldId(field.id);
              setEditingFieldId(field.id);
            }}
            onCommitEdit={(val) => renameField(field.id, val)}
            onCancelEdit={() => setEditingFieldId(null)}
            onMove={(id, x, y) =>
              onChange(fields.map((f) => (f.id === id ? { ...f, x, y } : f)))
            }
            onResize={(id, w, h) =>
              onChange(fields.map((f) => (f.id === id ? { ...f, width: w, height: h } : f)))
            }
            onRemove={removeField}
          />
        ))}
    </div>
  );
}

// ── Individual draggable/resizable field ─────────────────────────────────────
interface DraggableFieldProps {
  field: Field;
  scale: number;
  isSelected: boolean;
  isEditing: boolean;
  clampPosition: (x: number, y: number, w: number, h: number) => { x: number; y: number };
  onSelect: () => void;
  onStartEdit: () => void;
  onCommitEdit: (value: string) => void;
  onCancelEdit: () => void;
  onMove: (id: string, x: number, y: number) => void;
  onResize: (id: string, w: number, h: number) => void;
  onRemove: (e: React.MouseEvent, id: string) => void;
}

function DraggableField({
  field,
  scale,
  isSelected,
  isEditing,
  clampPosition,
  onSelect,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onMove,
  onResize,
  onRemove,
}: DraggableFieldProps) {
  const colour = FIELD_COLOURS[field.type];
  const [draftLabel, setDraftLabel] = useState(field.label || field.type);
  const [livePos, setLivePos] = useState<{ x: number; y: number } | null>(null);
  const [liveSize, setLiveSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    if (isEditing) {
      setDraftLabel(field.label || field.type);
    }
  }, [isEditing, field.label, field.type]);

  // ── Drag (works in BOTH Select mode and active placing mode) ──────────────
  const dragStart = useRef<{ mx: number; my: number; fx: number; fy: number; moved: boolean } | null>(null);
  const latestPosRef = useRef<{ x: number; y: number } | null>(null);

  const handleDragPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isEditing || e.button !== 0) return;
      e.stopPropagation();
      onSelect();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStart.current = { mx: e.clientX, my: e.clientY, fx: field.x, fy: field.y, moved: false };
      latestPosRef.current = null;
    },
    [isEditing, onSelect, field.x, field.y]
  );

  const handleDragPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragStart.current) return;
      e.stopPropagation();
      const dx = (e.clientX - dragStart.current.mx) / scale;
      const dy = (e.clientY - dragStart.current.my) / scale;
      if (!dragStart.current.moved && Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      dragStart.current.moved = true;
      const next = clampPosition(
        dragStart.current.fx + dx,
        dragStart.current.fy + dy,
        field.width,
        field.height
      );
      latestPosRef.current = next;
      setLivePos(next);
    },
    [scale, clampPosition, field.width, field.height]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const didMove = dragStart.current?.moved;
      const finalPos = latestPosRef.current;
      dragStart.current = null;
      latestPosRef.current = null;
      setLivePos(null);
      if (didMove && finalPos) {
        onMove(field.id, finalPos.x, finalPos.y);
      }
    },
    [field.id, onMove]
  );

  const cancelDrag = useCallback(() => {
    dragStart.current = null;
    latestPosRef.current = null;
    setLivePos(null);
  }, []);

  // ── Resize (committed once on pointerup for a single clean Undo step) ─────
  const resizeStart = useRef<{ mx: number; my: number; fw: number; fh: number; resized: boolean } | null>(null);
  const latestSizeRef = useRef<{ width: number; height: number } | null>(null);

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      onSelect();
      e.currentTarget.setPointerCapture(e.pointerId);
      resizeStart.current = { mx: e.clientX, my: e.clientY, fw: field.width, fh: field.height, resized: false };
      latestSizeRef.current = null;
    },
    [onSelect, field.width, field.height]
  );

  const handleResizePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!resizeStart.current) return;
      e.stopPropagation();
      const dw = (e.clientX - resizeStart.current.mx) / scale;
      const dh = (e.clientY - resizeStart.current.my) / scale;
      if (!resizeStart.current.resized && Math.abs(dw) < 1 && Math.abs(dh) < 1) return;
      resizeStart.current.resized = true;
      const next = {
        width: Math.max(20, resizeStart.current.fw + dw),
        height: Math.max(18, resizeStart.current.fh + dh),
      };
      latestSizeRef.current = next;
      setLiveSize(next);
    },
    [scale]
  );

  const finishResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const didResize = resizeStart.current?.resized;
      const finalSize = latestSizeRef.current;
      resizeStart.current = null;
      latestSizeRef.current = null;
      setLiveSize(null);
      if (didResize && finalSize) {
        onResize(field.id, finalSize.width, finalSize.height);
      }
    },
    [field.id, onResize]
  );

  const cancelResize = useCallback(() => {
    resizeStart.current = null;
    latestSizeRef.current = null;
    setLiveSize(null);
  }, []);

  const displayX = livePos ? livePos.x : field.x;
  const displayY = livePos ? livePos.y : field.y;
  const displayW = liveSize ? liveSize.width : field.width;
  const displayH = liveSize ? liveSize.height : field.height;
  const isRequired = field.required !== false;

  return (
    <div
      style={{
        position: 'absolute',
        left: displayX * scale,
        top: displayY * scale,
        width: displayW * scale,
        height: displayH * scale,
        border: isSelected ? '2px solid #D4A832' : `2px dashed ${colour}`,
        backgroundColor: isSelected ? 'rgba(212, 168, 50, 0.20)' : `${colour}18`,
        boxShadow: isSelected ? '0 0 0 2px rgba(212, 168, 50, 0.35)' : undefined,
        opacity: isRequired || isSelected ? 1 : 0.78,
        borderRadius: 4,
        overflow: 'visible',
        cursor: isEditing ? 'text' : livePos ? 'grabbing' : 'move',
        userSelect: 'none',
        touchAction: 'none',
        zIndex: livePos || liveSize ? 25 : isSelected ? 15 : 10,
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit();
      }}
      onPointerDown={handleDragPointerDown}
      onPointerMove={handleDragPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={cancelDrag}
      title="Drag to move • Arrow keys to nudge • Double-click to rename • Ctrl+D to duplicate • Delete to remove"
    >
      {/* Label or inline rename input */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          color: isSelected ? '#6B5416' : colour,
          fontSize: Math.max(8, 10 * scale),
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          pointerEvents: isEditing ? 'auto' : 'none',
          padding: '0 4px',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      >
        {isEditing ? (
          <input
            type="text"
            value={draftLabel}
            autoFocus
            onChange={(e) => setDraftLabel(e.target.value)}
            onBlur={() => onCommitEdit(draftLabel)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') onCommitEdit(draftLabel);
              if (e.key === 'Escape') onCancelEdit();
            }}
            className="w-full h-full bg-white/95 text-gray-900 text-[11px] px-1 rounded outline-none border border-[#D4A832]"
          />
        ) : field.type === 'checkbox' ? (
          <span style={{ fontSize: Math.max(10, 13 * scale), lineHeight: 1 }}>☐</span>
        ) : (
          <span className="inline-flex items-center gap-1 max-w-full truncate">
            <span className="truncate">{field.label || field.type}</span>
            {isRequired ? (
              <span style={{ color: '#dc2626', fontWeight: 800, flexShrink: 0 }} title="Mandatory field">*</span>
            ) : (
              <span
                style={{
                  fontSize: Math.max(7, 8 * scale),
                  lineHeight: 1,
                  padding: '1px 3px',
                  borderRadius: 3,
                  backgroundColor: '#e5e7eb',
                  color: '#4b5563',
                  fontWeight: 700,
                  flexShrink: 0,
                }}
                title="Optional field"
              >
                OPT
              </span>
            )}
          </span>
        )}
      </div>

      {/* Floating badge above checkboxes so small square boxes stay crisp and legible */}
      {!isEditing && field.type === 'checkbox' && (
        <div
          style={{
            position: 'absolute',
            top: -13,
            left: -2,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            whiteSpace: 'nowrap',
            zIndex: 22,
          }}
        >
          {field.groupName ? (
            <span
              style={{
                fontSize: 8.5,
                lineHeight: 1,
                fontWeight: 700,
                padding: '2px 4px',
                borderRadius: 4,
                backgroundColor: isRequired ? '#FEF3C7' : '#F3F4F6',
                color: isRequired ? '#92400E' : '#4B5563',
                border: isRequired ? '1px solid #F59E0B' : '1px solid #D1D5DB',
                boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
              }}
              title={isRequired ? `Choice group "${field.groupName}" — pick 1 required` : `Choice group "${field.groupName}" — optional`}
            >
              {field.groupName}
              {isRequired ? <span style={{ color: '#dc2626', marginLeft: 2 }}>*</span> : null}
            </span>
          ) : isRequired ? (
            <span
              style={{
                fontSize: 9,
                lineHeight: 1,
                fontWeight: 800,
                padding: '1px 3px',
                borderRadius: 3,
                backgroundColor: '#FEE2E2',
                color: '#DC2626',
                border: '1px solid #FCA5A5',
              }}
              title="Mandatory checkbox"
            >
              *
            </span>
          ) : (
            <span
              style={{
                fontSize: 7.5,
                lineHeight: 1,
                fontWeight: 700,
                padding: '1.5px 3px',
                borderRadius: 3,
                backgroundColor: '#F3F4F6',
                color: '#4B5563',
                border: '1px solid #D1D5DB',
              }}
              title="Optional checkbox"
            >
              OPT
            </span>
          )}
        </div>
      )}

      {/* Resize handle (bottom-right corner) */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          right: 0,
          width: 11,
          height: 11,
          backgroundColor: isSelected ? '#D4A832' : colour,
          cursor: 'se-resize',
          touchAction: 'none',
          borderTopLeftRadius: 3,
        }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={finishResize}
        onPointerCancel={cancelResize}
      />

      {/* Delete button (top-right) */}
      <div
        style={{
          position: 'absolute',
          top: -9,
          right: -9,
          backgroundColor: 'white',
          border: '1px solid #d1d5db',
          borderRadius: '50%',
          width: 18,
          height: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          zIndex: 20,
          boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => onRemove(e, field.id)}
        title="Delete field"
      >
        <svg width="10" height="10" viewBox="0 0 20 20" fill="#6b7280">
          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
        </svg>
      </div>
    </div>
  );
}
