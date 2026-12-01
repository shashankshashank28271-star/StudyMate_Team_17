export function calculateStreaks(dateKeys, todayKey) {
  const dates = [...new Set(dateKeys)].sort()
  let longest = 0
  let current = 0
  let run = 0
  let previous = ''

  for (const dateKey of dates) {
    const date = new Date(`${dateKey}T12:00:00Z`)
    const priorDate = new Date(`${previous}T12:00:00Z`)
    const consecutive = previous && date.getTime() - priorDate.getTime() === 86_400_000
    run = consecutive ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = dateKey
  }

  const active = new Set(dates)
  let cursor = todayKey
  if (!active.has(cursor)) {
    const yesterday = new Date(`${todayKey}T12:00:00Z`)
    yesterday.setUTCDate(yesterday.getUTCDate() - 1)
    cursor = yesterday.toISOString().slice(0, 10)
  }
  while (active.has(cursor)) {
    current += 1
    const previousDate = new Date(`${cursor}T12:00:00Z`)
    previousDate.setUTCDate(previousDate.getUTCDate() - 1)
    cursor = previousDate.toISOString().slice(0, 10)
  }

  return { current, longest }
}

export function getMetricValue(metric, stats) {
  const values = {
    focus_sessions: stats.focusSessions,
    focus_45m: stats.focus45Minutes,
    focus_hours: stats.focusHours,
    longest_streak: stats.longestStreak,
    current_streak: stats.currentStreak,
    planner_tasks: stats.plannerTasks,
    active_days: stats.activeDays,
    flashcards_studied: stats.flashcardsStudied,
    flashcards_known: stats.flashcardsKnown,
    flashcard_decks: stats.flashcardDecks,
    practice_questions: stats.practiceQuestions,
    practice_accuracy: stats.practiceAccuracyProgress,
    exam_milestones: stats.examMilestones,
    revision_tasks: stats.revisionTasks,
    mock_tests: stats.mockTests,
    mock_score_improvement: stats.mockScoreImprovement,
    daily_goals: stats.dailyGoals,
    weekly_goals: stats.weeklyGoals,
  }
  return Object.hasOwn(values, metric) ? (values[metric] ?? null) : null
}
