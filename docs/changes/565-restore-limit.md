# 565. The restore limit is 100 MB, and the screen says so

- The API accepted 400 MB, but the web servers in front can allow 100 MB at most, so the API limit is now 100 MB. The real backup was about 22 MB with no photos on 2026-12-29 (measured by size only).
- The restore screen names the limit, refuses a larger file before sending it, and says "larger than 100 MB" on a 413 answer.
- The restore request waits up to 300 s instead of 30 s, as long as the web server does.
- The web server limits themselves (100 MB on the restore path, 9 MB on the other API paths, for photos, card files and CSV) come from project-standards#1821 through the standards sync.
