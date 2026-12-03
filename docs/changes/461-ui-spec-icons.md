# Apply the UI spec and the shared icon map (#461)

Part of sirloinbh/project-standards#1221. The pages were compared with `docs/ui-spec.md` of design-system.

| Difference found                                                                                                              | Fix                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `app.tsx` imported `CalendarDays`, `LayoutDashboard` and `Settings2` from `lucide-react` (the icon import check flagged them) | Import `DayLogIcon`, `DashboardIcon` and `SettingsIcon` from `lib/icons`                                                               |
| Raw `text-sm`, `text-xs`, `text-base`, `text-lg` and `text-2xl` in 27 page files                                              | `text-body-sm`, `text-caption` (muted small text), `text-title`, `text-stat`; the phone-only `max-sm:text-xs` on two tables is dropped |
| Half-step spacing (`gap-0.5`, `py-0.5`, `mt-0.5`, `gap-1.5`, `py-1.5`)                                                        | 4px steps (`gap-1`, `py-1`, `mt-1`, `gap-2`, `py-2`)                                                                                   |
| Four copies of the select class list (`selectClass`) on 31 `<select>` elements                                                | The kit `NativeSelect`; the copies are removed                                                                                         |

With `iconImportConfig()` added to the ESLint config for a run, `frontend/src` reports no violation. The managed `eslint.config.mjs` does not turn the check on yet; that is a central change.
