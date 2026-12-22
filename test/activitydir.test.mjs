import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityDir } from '../server/recent.mjs';
import { activityDir as journalActivityDir } from '../plugins/claudar-journal/src/record.mjs';

test('the server reads the activity log where the day journal writes it', () => {
  const override = process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR;
  try {
    delete process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR;
    assert.equal(activityDir(), journalActivityDir());
    process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR = '/tmp/elsewhere';
    assert.equal(activityDir(), journalActivityDir());
  } finally {
    if (override === undefined) delete process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR;
    else process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR = override;
  }
});
