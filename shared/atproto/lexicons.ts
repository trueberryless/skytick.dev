import { defineLexicons, field, space } from 'airspace/lexicon'

export const lexicons = defineLexicons('dev.skytick', {
  list: {
    description: 'A list of tasks.',
    name: field.text({ max: 100 }),
    color: field.text({ max: 9 }).optional().describe('Hex color of the list, e.g. #3b82f6.'),
    icon: field.text({ max: 32 }).optional().describe('Icon of the list, e.g. home or work.'),
    order: field.number().optional().describe('Position among the lists, lowest first.'),
    archivedAt: field.datetime().optional().describe('When the list was archived; absent while it is active.'),
    deletedAt: field
      .datetime()
      .optional()
      .describe('When the list was deleted. Only used in shared lists, where other members keep their copies.'),
    createdAt: field.datetime(),
    updatedAt: field.datetime().optional(),
  },

  todo: {
    description: 'A task on a list.',
    list: field.text({ max: 64 }).describe('Record key (rkey) of the list this task belongs to.'),
    text: field.text({ max: 500 }),
    notes: field.text({ max: 2000 }).optional().describe('Longer notes about the task.'),
    link: field.text({ max: 2000, format: 'uri' }).optional().describe('A web link related to the task.'),
    done: field.boolean(),
    doneAt: field.datetime().optional().describe('When the task was checked off; absent while it is open.'),
    starred: field.boolean().optional().describe('Whether the task is starred.'),
    parent: field
      .text({ max: 64 })
      .optional()
      .describe('Record key (rkey) of the task this one is a subtask of; absent for top-level tasks.'),
    order: field.number().optional().describe('Position within its list, lowest first.'),
    dueOn: field.text({ max: 10 }).optional().describe('Local date (YYYY-MM-DD) the task is due.'),
    remindAt: field
      .datetime()
      .optional()
      .describe('When to send a reminder; always on a full hour of the account holder local time.'),
    recurrence: field
      .text({ max: 64 })
      .optional()
      .describe('Record key (rkey) of the recurrence this task was generated from.'),
    occurrenceOn: field
      .text({ max: 10 })
      .optional()
      .describe('Local date (YYYY-MM-DD) of the occurrence this task was generated for.'),
    deletedAt: field
      .datetime()
      .optional()
      .describe('When the task was deleted. Only used in shared lists, where other members keep their copies.'),
    createdAt: field.datetime(),
    updatedAt: field.datetime().optional(),
  },

  recurrence: {
    description: 'A rule that adds a task to a list again and again.',
    list: field.text({ max: 64 }).describe('Record key (rkey) of the list the tasks are added to.'),
    text: field.text({ max: 500 }),
    freq: field.enum(['daily', 'weekly', 'monthly', 'yearly']),
    interval: field.number({ min: 1, max: 999 }).describe('Repeat every N days, weeks, months or years.'),
    weekdays: field
      .list(field.number({ min: 0, max: 6 }), { max: 7 })
      .optional()
      .describe('Weekdays 0-6 (Sun-Sat) for weekly rules; absent means the weekday of startOn.'),
    monthDay: field
      .number({ min: 1, max: 31 })
      .optional()
      .describe(
        'Day of the month for monthly rules; absent means the day of startOn. Short months use their last day.',
      ),
    remindHour: field
      .number({ min: 0, max: 23 })
      .optional()
      .describe('Local hour (0-23) at which each generated task sends a reminder; absent means no reminder.'),
    startOn: field.text({ max: 10 }).describe('Local date (YYYY-MM-DD) of the first occurrence.'),
    endOn: field.text({ max: 10 }).optional().describe('Local date (YYYY-MM-DD) after which no tasks are added.'),
    paused: field.boolean().optional(),
    lastGeneratedOn: field
      .text({ max: 10 })
      .optional()
      .describe('Local date (YYYY-MM-DD) of the newest occurrence that was already turned into a task.'),
    deletedAt: field
      .datetime()
      .optional()
      .describe('When the rule was deleted. Only used in shared lists, where other members keep their copies.'),
    createdAt: field.datetime(),
    updatedAt: field.datetime().optional(),
  },

  preferences: {
    key: 'self',
    description: 'Settings of the account, the same on every device.',
    theme: field.enum(['system', 'light', 'dark']).optional(),
    accent: field.text({ max: 9 }).optional().describe('Hex accent color, e.g. #3b82f6.'),
    locale: field.text({ max: 16 }).optional().describe('Language of the interface, e.g. de.'),
    hideDone: field.boolean().optional().describe('Whether completed tasks are hidden.'),
    singleKey: field.boolean().optional().describe('Whether single-key keyboard shortcuts are on.'),
    dateSortedLists: field
      .list(field.text({ max: 64 }), { max: 500 })
      .optional()
      .describe('Record keys (rkeys) of the lists sorted by due date instead of by hand.'),
    viewWide: field.text({ max: 32 }).optional().describe('How lists are shown on wide screens, e.g. lists or board.'),
    viewCompact: field.text({ max: 32 }).optional().describe('How lists are shown on phones, e.g. focus or lists.'),
    updatedAt: field.datetime(),
  },

  vault: space(['list', 'todo', 'recurrence', 'preferences'], {
    key: 'self',
    title: 'Skytick',
    description: 'Private Skytick lists, tasks, recurring tasks and settings.',
  }),

  shared: space(['list', 'todo', 'recurrence'], {
    key: 'tid',
    title: 'Skytick shared list',
    description: 'A Skytick list shared with other people, who can read and edit it.',
  }),
})
