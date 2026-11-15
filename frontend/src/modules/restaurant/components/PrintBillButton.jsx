'use client';

import * as React from 'react';
import { Printer } from 'lucide-react';
import { useToast } from '@/shared/ui/toast';
import { errorMessage } from '../api/client';
import { printBill, useBillPrinter, usePrintOrderBill, usePrintTableBill } from '../api/hooks';
import { Button } from './ui';

/**
 * "Print bill": straight to the bill printer when one is set up on the Printers page,
 * otherwise the printable bill opens in the browser as before.
 */
export function PrintBillButton({ orderId, ...props }) {
  const printer = useBillPrinter();
  const send = usePrintOrderBill();
  const { toast } = useToast();
  if (printer) {
    return (
      <Button loading={send.isPending} onClick={() => send.mutate(orderId)} title={`Prints on ${printer.name}`} {...props}>
        <Printer /> Print bill
      </Button>
    );
  }
  return (
    <Button onClick={() => printBill(orderId).catch((e) => toast(errorMessage(e), 'danger'))} {...props}>
      <Printer /> Print bill
    </Button>
  );
}

/** Whole-table bill. Only shown when there is a printer to send it to. */
export function PrintTableBillButton({ number, className }) {
  const printer = useBillPrinter();
  const send = usePrintTableBill();
  if (!printer) return null;
  return (
    <Button className={className} loading={send.isPending} onClick={() => send.mutate(number)} title={`Prints on ${printer.name}`}>
      <Printer /> Print bill
    </Button>
  );
}
