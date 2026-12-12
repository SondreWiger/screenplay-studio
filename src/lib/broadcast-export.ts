/**
 * Broadcast left Screenplay Studio in 4.0 (TVOS does it now). Until the tables
 * are dropped (90 days after launch), owners can download everything their
 * project had in them as one JSON file.
 */
export const BROADCAST_TABLES = [
  'broadcast_stories', 'broadcast_rundowns', 'broadcast_wire_feeds', 'broadcast_wire_stories',
  'broadcast_sources', 'broadcast_mos_devices', 'broadcast_graphics_templates', 'broadcast_graphics_cues',
  'broadcast_as_run_log', 'broadcast_timing_marks', 'broadcast_stream_ingests', 'broadcast_stream_outputs',
  'broadcast_switcher_state', 'broadcast_comms_channels', 'broadcast_playout_items', 'broadcast_contacts',
] as const;

/** Tables without project_id, read through their parent. */
export const BROADCAST_CHILD_TABLES = [
  { table: 'broadcast_story_versions', parent: 'broadcast_stories', key: 'story_id' },
  { table: 'broadcast_rundown_items', parent: 'broadcast_rundowns', key: 'rundown_id' },
] as const;

export const TVOS_URL = process.env.NEXT_PUBLIC_TVOS_URL || null;
