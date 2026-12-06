# Task 08.1 - Frontend Settings/i18n Regression Report

## Root causes

The original failing run had four test failures:

1. `App.settings.test.tsx` - the Settings screen could not find the localized appearance and language heading because `settings.appearance` was missing. The same missing Settings dictionary entries caused each of the three Settings page tests to stop while opening Settings.
2. `i18n.test.tsx` - the localization key check found `settings.usernameHintEmail` and `settings.studentPassword` missing from the dictionaries. Both password visibility keys were present and have been retained.

During verification, the Settings tests also exposed two related incomplete translations: the English username hint used a replacement character instead of the 3-32 separator, and the Settings error flow referenced missing `errors.STUDENT_ENDPOINT_NOT_FOUND` and `errors.debugDetails` keys. These translations were corrected in both locales.

## Files changed

- `frontend/src/locales/en.ts`
- `frontend/src/locales/vi.ts`

No component, test, backend, API, or database files were changed for this fix. Existing Assignment Submission translations were preserved.

## Translation keys restored

Both locale dictionaries now include matching Settings keys:

- `settings.appearance`, `settings.appearanceBody`
- `settings.theme`, `settings.light`, `settings.dark`
- `settings.linkedStudents`, `settings.noStudents`, `settings.noStudentsBody`, `settings.linked`
- `settings.usernameHintEmail`, `settings.studentPassword`
- Existing `settings.showPassword` and `settings.hidePassword` entries were retained.

Both locale dictionaries also now define `errors.STUDENT_ENDPOINT_NOT_FOUND` and `errors.debugDetails` for the Settings error flow. Matching dictionary structure is verified by the i18n test.

## Verification

Commands were run from `frontend/`:

- `npm test -- --run` - PASS; 6 test files and 20 tests passed.
- `npm run build` - PASS; TypeScript compilation and Vite production build completed.

## Remaining issues

None found in the requested frontend suite or build. No production database or external environment was accessed.
