export async function deliverNotifications({
  recipients,
  isEligible = async () => true,
  send,
  onOutcome = () => {},
}) {
  const results = [];
  for (const recipient of recipients ?? []) {
    let eligible;
    try {
      eligible = await isEligible(recipient);
    } catch (error) {
      const result = { outcome: 'failed', error };
      results.push({ recipient, ...result });
      onOutcome(recipient, result);
      continue;
    }
    if (!eligible) {
      const result = { outcome: 'skipped' };
      results.push({ recipient, ...result });
      onOutcome(recipient, result);
      continue;
    }
    try {
      await send(recipient);
      const result = { outcome: 'sent' };
      results.push({ recipient, ...result });
      onOutcome(recipient, result);
    } catch (error) {
      const result = { outcome: 'failed', error };
      results.push({ recipient, ...result });
      onOutcome(recipient, result);
    }
  }
  return results;
}
