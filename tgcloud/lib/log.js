const ALLOWED_FIELDS = [
  'chat_type',
  'language',
  'outcome',
  'error_name',
  'operation',
  'member_count',
  'expected_members',
  'organizer_status',
  'bot_status',
];

export function serializeLog(event, fields = {}) {
  if (typeof event !== 'string') throw new TypeError('Log event must be a string');

  const entry = { event };
  for (const key of ALLOWED_FIELDS) {
    if (typeof fields[key] === 'string') entry[key] = fields[key];
  }
  return JSON.stringify(entry);
}

export function writeLog(event, fields = {}, sink = console) {
  sink.info(serializeLog(event, fields));
}
