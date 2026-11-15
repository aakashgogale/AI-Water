'use client';

import * as React from 'react';
import { WhatsAppIcon } from '@/shared/components/WhatsAppIcon';
import { useToast } from '@/shared/ui/toast';
import { errorMessage } from '../api/client';
import { shareBillOnWhatsApp } from '../api/hooks';
import { Button, IconButton } from './ui';

/**
 * One tap: WhatsApp opens on the guest's number with the bill written out and a link to the full bill, ready to
 * send. Pass `orderId` for one order, or `tableNumber` for everything open at a table (a bill request).
 */
export function WhatsAppBillButton({ orderId, tableNumber, iconOnly = false, size = 'sm', variant = 'secondary', className }) {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);

  const share = async (e) => {
    e?.stopPropagation?.();
    setBusy(true);
    try {
      const sent = await shareBillOnWhatsApp({ orderId, tableNumber });
      if (!sent.phone) toast('No number on this order: pick the guest in WhatsApp.', 'info');
    } catch (err) {
      toast(errorMessage(err), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const label = tableNumber ? `Send table ${tableNumber}'s bill on WhatsApp` : 'Send the bill on WhatsApp';
  if (iconOnly) {
    return (
      <IconButton label={label} size="icon-sm" onClick={share} disabled={busy} className={className} style={{ color: '#25D366' }}>
        <WhatsAppIcon />
      </IconButton>
    );
  }
  return (
    <Button size={size} variant={variant} loading={busy} onClick={share} className={className} title={label}>
      <WhatsAppIcon style={{ color: '#25D366' }} /> WhatsApp bill
    </Button>
  );
}

export default WhatsAppBillButton;
