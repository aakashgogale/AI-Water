'use client';

import * as React from 'react';
import { panelFetch } from '../api/client';
import { useBillFormat, useSaveBillFormat } from '../api/hooks';
import { Button, Card, CardHeader, Textarea, Toggle } from './ui';

/** Bill format (7.5), owner only: header and footer lines, logo, guest name and a UPI QR for the amount due. */
export function BillFormatCard() {
  const { data } = useBillFormat();
  const save = useSaveBillFormat();
  const [form, setForm] = React.useState(null);
  const [preview, setPreview] = React.useState('');
  React.useEffect(() => {
    if (data) setForm({ header_text: data.header_text, footer_text: data.footer_text, show_logo: data.show_logo, show_customer: data.show_customer, upi_qr: data.upi_qr });
  }, [data]);
  const loadPreview = React.useCallback(async () => {
    try {
      const blob = await panelFetch('/v1/bill-format/preview.png', { asBlob: true, noMock: true });
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(blob);
      });
    } catch {
      setPreview('');
    }
  }, []);
  React.useEffect(() => {
    if (data) loadPreview();
  }, [data, loadPreview]);
  if (!form) return null;
  const row = (key, label, hint) => (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
      <span className="text-[13px]">{label}{hint && <span className="block text-xs text-text-muted">{hint}</span>}</span>
      <Toggle checked={form[key]} onChange={(v) => setForm({ ...form, [key]: v })} label={label} />
    </div>
  );
  return (
    <Card>
      <CardHeader title="Bill format" description="How printed and shared bills look. Amounts never change here."
        actions={<Button variant="primary" loading={save.isPending} onClick={() => save.mutate(form)}>Save</Button>} />
      <div className="grid gap-4 p-5 lg:grid-cols-[1fr_260px]">
        <div className="grid gap-3">
          <Textarea label="Header lines" rows={3} value={form.header_text} onChange={(e) => setForm({ ...form, header_text: e.target.value })}
            placeholder="FSSAI licence no.&#10;Open 8 am – 11 pm" hint="Up to 4 lines of 48 characters, under your name and address." />
          <Textarea label="Footer lines" rows={2} value={form.footer_text} onChange={(e) => setForm({ ...form, footer_text: e.target.value })}
            placeholder="Thank you! Please visit again." />
          {row('upi_qr', 'UPI QR for the amount due', data.has_upi_id ? 'Printed at the bottom of unpaid bills; a Pay button on shared bills.' : 'Add your UPI ID in Settings first.')}
          {row('show_customer', "Guest's name on the bill")}
          {row('show_logo', 'Logo on shared and PDF bills', data.has_logo ? null : 'Upload a logo in Settings.')}
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Receipt preview <span className="text-xs text-text-muted">(after saving)</span></p>
          {preview ? <img src={preview} alt="Bill preview" className="w-full rounded border border-border bg-white" /> : <p className="text-xs text-text-muted">No preview</p>}
        </div>
      </div>
    </Card>
  );
}

export default BillFormatCard;
