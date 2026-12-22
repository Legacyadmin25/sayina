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
}: FieldPlacerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);

  // Clear selection when switching pages
  useEffect(() => {
    setSelectedFieldId(null);
    setEditingFieldId(null);
  }, [currentPage]);

  // Keyboard shortcuts for selected field: Delete/Backspace removes, Ctrl/Cmd+D duplicates
  useEffect(() => {
    if (!selectedFieldId || editingFieldId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onChange(fields.filter((f) => f.id !== selectedFieldId));
        setSelectedFieldId(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const source = fields.find((f) => f.id === selectedFieldId);
        if (!source) return;
        const duplicate: Field = {
          ...source,
          id: `field-${source.type}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          y: source.y + Math.max(28, source.height + 6),
        };
        onChange([...fields, duplicate]);
        setSelectedFieldId(duplicate.id);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedFieldId, editingFieldId, fields, onChange]);

  // ── Place a new field on click (centered on the line vertically) ────────────
  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === containerRef.current && !isPlacing) {
      setSelectedFieldId(null);
      setEditingFieldId(null);
      return;
    }
    if (!isPlacing || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const clickX = (e.clientX - rect.left) / scale;
    const clickY = (e.clientY - rect.top) / scale;
    const defaults = FIELD_DEFAULTS[activeTool];

    const x = Math.max(0, clickX - Math.min(20, defaults.width * 0.15));
    const y = Math.max(0, clickY - defaults.height / 2);

    const newField: Field = {
      id: `field-${activeTool}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      type: activeTool,
      x,
      y,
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
            isPlacing={isPlacing}
            isSelected={selectedFieldId === field.id}
            isEditing={editingFieldId === field.id}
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
  isPlacing: boolean;
  isSelected: boolean;
  isEditing: boolean;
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
  isPlacing,
  isSelected,
  isEditing,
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

  useEffect(() => {
    if (isEditing) {
      setDraftLabel(field.label || field.type);
    }
  }, [isEditing, field.label, field.type]);

  // ── Drag ──────────────────────────────────────────────────────────────────
  const dragStart = useRef<{ mx: number; my: number; fx: number; fy: number } | null>(null);

  const handleDragPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (isEditing) return;
    e.stopPropagation();
    onSelect();
    if (isPlacing) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = { mx: e.clientX, my: e.clientY, fx: field.x, fy: field.y };
  }, [isEditing, isPlacing, onSelect, field.x, field.y]);

  const handleDragPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    e.stopPropagation();
    const dx = (e.clientX - dragStart.current.mx) / scale;
    const dy = (e.clientY - dragStart.current.my) / scale;
    onMove(field.id, Math.max(0, dragStart.current.fx + dx), Math.max(0, dragStart.current.fy + dy));
  }, [field.id, scale, onMove]);

  const handleDragPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    dragStart.current = null;
  }, []);

  // ── Resize ────────────────────────────────────────────────────────────────
  const resizeStart = useRef<{ mx: number; my: number; fw: number; fh: number } | null>(null);

  const handleResizePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onSelect();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStart.current = { mx: e.clientX, my: e.clientY, fw: field.width, fh: field.height };
  }, [onSelect, field.width, field.height]);

  const handleResizePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeStart.current) return;
    e.stopPropagation();
    const dw = (e.clientX - resizeStart.current.mx) / scale;
    const dh = (e.clientY - resizeStart.current.my) / scale;
    onResize(
      field.id,
      Math.max(20, resizeStart.current.fw + dw),
      Math.max(18, resizeStart.current.fh + dh)
    );
  }, [field.id, scale, onResize]);

  const handleResizePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    resizeStart.current = null;
  }, []);

  return (
    <div
      style={{
        position: 'absolute',
        left: field.x * scale,
        top: field.y * scale,
        width: field.width * scale,
        height: field.height * scale,
        border: isSelected ? '2px solid #D4A832' : `2px dashed ${colour}`,
        backgroundColor: isSelected ? 'rgba(212, 168, 50, 0.20)' : `${colour}18`,
        boxShadow: isSelected ? '0 0 0 2px rgba(212, 168, 50, 0.35)' : undefined,
        borderRadius: 4,
        overflow: 'visible',
        cursor: isPlacing ? 'crosshair' : 'move',
        userSelect: 'none',
        touchAction: 'none',
        zIndex: isSelected ? 15 : 10,
      }}
      onClick={(e) => {
        if (!isPlacing) e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit();
      }}
      onPointerDown={handleDragPointerDown}
      onPointerMove={handleDragPointerMove}
      onPointerUp={handleDragPointerUp}
      title="Drag to move • Double-click to rename • Ctrl+D to duplicate • Delete to remove"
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
        ) : (
          <span className="truncate">{field.type === 'checkbox' ? '☐' : (field.label || field.type)}</span>
        )}
      </div>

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
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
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
