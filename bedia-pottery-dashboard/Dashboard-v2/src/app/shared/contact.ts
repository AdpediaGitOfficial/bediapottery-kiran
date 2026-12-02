/** tel: link from a stored phone number (keeps a leading +). */
export function telHref(phone: string | undefined | null): string {
  const p = (phone ?? '').replace(/[^\d+]/g, '');
  return p ? `tel:${p}` : '';
}

/**
 * WhatsApp wants country code + number, digits only. A number saved without a country code
 * can't be guessed, so it is used as stored (the studio's customers are normally saved with +971).
 */
export function waHref(phone: string | undefined | null): string {
  const d = (phone ?? '').replace(/\D/g, '').replace(/^00/, '');
  return d ? `https://wa.me/${d}` : '';
}
