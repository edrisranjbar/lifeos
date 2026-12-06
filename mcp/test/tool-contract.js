// Published MCP surface: keeping this list explicit catches accidental
// removals, renames, additions and duplicates in unit and stdio tests.
export const stableToolNames = [
  'lifeos_query',
  'lifeos_create_goal', 'lifeos_update_goal', 'lifeos_delete_goal',
  'lifeos_create_task', 'lifeos_update_task', 'lifeos_complete_task', 'lifeos_delete_task',
  'lifeos_complete_habit', 'lifeos_uncomplete_habit',
  'lifeos_log_expense', 'lifeos_set_income',
  'lifeos_create_note', 'lifeos_update_note', 'lifeos_delete_note',
  'lifeos_create_notepad_document', 'lifeos_update_notepad_document', 'lifeos_delete_notepad_document',
].sort();
