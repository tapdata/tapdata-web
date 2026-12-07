import assert from 'node:assert/strict'
import { test } from 'node:test'
import en from '../../../locale/lang/en.js'
import zhCN from '../../../locale/lang/zh-CN.js'
import zhTW from '../../../locale/lang/zh-TW.js'
import { dateOptions } from './date-options.mjs'

test('date and time options retain the persisted Date key for DateTime', () => {
  for (const locale of [en, zhCN, zhTW]) {
    assert.deepEqual(
      dateOptions((key) => locale[key]),
      [
        { label: 'DateTime', value: 'Date' },
        { label: 'Date', value: 'DateOnly' },
        { label: 'Time', value: 'TimeOnly' },
      ],
    )
  }
})
