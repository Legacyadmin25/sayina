import React, { useState, useContext, createContext } from 'react';

interface PopoverProps {
  children: React.ReactNode;
  className?: string;
}

interface PopoverTriggerProps {
  children: React.ReactNode;
  asChild?: boolean;
}

interface PopoverContentProps {
  children: React.ReactNode;
  className?: string;
}

const PopoverContext = createContext<{
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
}>({ open: false, setOpen: () => {} });

export function Popover({ children, className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  return (
    <PopoverContext.Provider value={{ open, setOpen }}>
      <div className={`relative inline-block ${className || ''}`}>{children}</div>
    </PopoverContext.Provider>
  );
}

export function PopoverTrigger({ children, asChild }: PopoverTriggerProps) {
  const { setOpen } = useContext(PopoverContext);
  const toggle = () => setOpen((prev) => !prev);

  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{ onClick?: (e: React.MouseEvent) => void }>;
    return React.cloneElement(child, {
      onClick: (e: React.MouseEvent) => {
        child.props.onClick?.(e);
        toggle();
      },
    });
  }
  return (
    <button type="button" onClick={toggle}>
      {children}
    </button>
  );
}

export function PopoverContent({ children, className }: PopoverContentProps) {
  const { open } = useContext(PopoverContext);
  if (!open) return null;
  return (
    <div className={`absolute z-50 mt-1 w-48 rounded-md border bg-white shadow-lg ${className || ''}`}>
      {children}
    </div>
  );
}
