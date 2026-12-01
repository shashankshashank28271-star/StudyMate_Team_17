import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateStreaks, getMetricValue } from './achievementMath.js'

test('calculates current and longest streaks across consecutive dates', () => {
  assert.deepEqual(
    calculateStreaks(['2026-12-01', '2026-12-02', '2026-12-03'], '2026-12-03'),
    { current: 3, longest: 3 },
  )
})

test('preserves the longest streak while restarting after a gap', () => {
  assert.deepEqual(
    calculateStreaks(['2026-11-28', '2026-11-29', '2026-12-01', '2026-12-02'], '2026-12-03'),
    { current: 2, longest: 2 },
  )
})

test('expires the current streak when activity is older than yesterday', () => {
  assert.deepEqual(
    calculateStreaks(['2026-11-28', '2026-11-29'], '2026-12-03'),
    { current: 0, longest: 2 },
  )
})

test('does not report metrics for activity sources without persisted records', () => {
  assert.equal(getMetricValue('focus_sessions', { focusSessions: 4 }), 4)
  assert.equal(getMetricValue('practice_questions', { focusSessions: 4 }), null)
})

test('reads connected flashcard, practice, and exam metrics', () => {
  const stats = {
    flashcardsStudied: 50,
    flashcardsKnown: 12,
    practiceQuestions: 20,
    practiceAccuracyProgress: 80,
    examMilestones: 3,
  }

  assert.equal(getMetricValue('flashcards_studied', stats), 50)
  assert.equal(getMetricValue('flashcards_known', stats), 12)
  assert.equal(getMetricValue('practice_questions', stats), 20)
  assert.equal(getMetricValue('practice_accuracy', stats), 80)
  assert.equal(getMetricValue('exam_milestones', stats), 3)
})
