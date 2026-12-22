/**
 * Submit a signed PayFast checkout POST form in exact key order.
 */
export function submitPayfastCheckout(
  paymentUrl: string,
  paymentData: Record<string, string | number | undefined | null>
): void {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = paymentUrl;
  form.style.display = 'none';

  Object.entries(paymentData).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    const trimmed = String(value).trim();
    if (!trimmed) return;
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = key;
    input.value = trimmed;
    form.appendChild(input);
  });

  document.body.appendChild(form);
  form.submit();
}
