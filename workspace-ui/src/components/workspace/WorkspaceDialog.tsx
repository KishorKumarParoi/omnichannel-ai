import { ReactNode } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

interface WorkspaceDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: ReactNode;
  role?: 'dialog' | 'alertdialog';
  maxWidthClass?: string;
  disableClose?: boolean;
  children: ReactNode;
}

/**
 * Accessible modal dialog wrapper for workspace views built on shadcn Dialog / AlertDialog.
 */
export function WorkspaceDialog({
  open,
  onClose,
  title,
  description,
  icon,
  role = 'dialog',
  maxWidthClass = 'sm:max-w-md',
  disableClose = false,
  children,
}: WorkspaceDialogProps) {
  const isMobile = useIsMobile();

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && !disableClose) {
      onClose();
    }
  }

  if (role === 'alertdialog') {
    return (
      <AlertDialog open={open} onOpenChange={handleOpenChange}>
        <AlertDialogContent
          className={cn(
            'max-h-[90dvh] overflow-y-auto overscroll-contain p-6',
            maxWidthClass.startsWith('max-w-') ? `sm:${maxWidthClass}` : maxWidthClass
          )}
        >
          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              {icon && (
                <span aria-hidden="true" className="shrink-0">
                  {icon}
                </span>
              )}
              <AlertDialogTitle className="font-display text-base font-bold">
                {title}
              </AlertDialogTitle>
            </div>
            {description && (
              <AlertDialogDescription className="text-xs">
                {description}
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <Separator />
          {children}
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={handleOpenChange} dismissible={!disableClose}>
        <DrawerContent>
          <DrawerHeader>
            <div className="flex items-center gap-2">
              {icon && (
                <span aria-hidden="true" className="shrink-0">
                  {icon}
                </span>
              )}
              <DrawerTitle>{title}</DrawerTitle>
            </div>
            {description && <DrawerDescription>{description}</DrawerDescription>}
          </DrawerHeader>
          <Separator />
          <div className="overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!disableClose}
        className={cn(
          'max-h-[90dvh] overflow-y-auto overscroll-contain p-6',
          maxWidthClass.startsWith('max-w-') ? `sm:${maxWidthClass}` : maxWidthClass
        )}
      >
        <DialogHeader>
          <div className="flex items-center gap-2 pr-6">
            {icon && (
              <span aria-hidden="true" className="shrink-0">
                {icon}
              </span>
            )}
            <DialogTitle className="font-display text-base font-bold">
              {title}
            </DialogTitle>
          </div>
          {description && (
            <DialogDescription className="text-xs">
              {description}
            </DialogDescription>
          )}
        </DialogHeader>
        <Separator />
        {children}
      </DialogContent>
    </Dialog>
  );
}
