/** The link in an InBody 380 sheet's QR code, for a made-up person of 80 kg. */
export function sheetLink({ taken = '20260609173005', id = '5550100', weight = '0800', model = '380H-83' } = {}) {
  const code = [
    model,
    'P000000000',
    id.padEnd(28, '!'),
    '1750',
    '0400',
    'F',
    taken,
    'PASS',
    '0'.repeat(23),
    // Water in and outside cells, dry lean, and fat.
    '0290',
    '0175',
    '0175',
    '0160',
    '0'.repeat(28),
    // Everything but fat.
    '0640',
    '0'.repeat(8),
    weight,
    '0'.repeat(16),
    // Muscle.
    '0362',
    '0'.repeat(29),
    // Percent of fat.
    '0200',
    '0'.repeat(152),
    // Visceral fat area.
    '0712',
    '0'.repeat(24),
    // Muscle's share of the weight.
    '0453',
    '000/000/000',
  ];
  return `https://qrcode.inbody.com?IBData=${code.join('')}`;
}
