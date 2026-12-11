# Study Planner: setup and user guide

The planner is a standalone page added alongside the existing loan portal. It does not change the loan portal or require its MySQL database.

## What it does

- Create one or more exam-preparation plans with a heading, start date, duration, and optional exam date.
- Assign topics to plan days, add a subject, scheduled study time, and study-guide notes.
- Browse the calendar and open the topics assigned to each date.
- Open a topic's study guide from the daily checklist.
- Open a topic to add subtopics beneath it. Each subtopic has its own checkbox and photo proof.
- Mark a subtopic complete by ticking its checkbox and selecting a photo. The planner saves the photo and completion date and time for that subtopic.
- Uncheck a completed subtopic to remove its completion status and saved photo.
- Keep plans and completion proofs in the browser's IndexedDB storage.

## Files

- `study-planner.html` — page structure and dialogs.
- `study-planner.css` — layout and responsive styles.
- `study-planner.js` — calendar, plans, topic checklist, photo handling, and browser storage.

## Run it in Visual Studio Code

1. Open the project folder (`Loan9`) in Visual Studio Code.
2. Install the **Live Server** extension from the Extensions panel if it is not already installed.
3. In Explorer, right-click `study-planner.html` and choose **Open with Live Server**. Alternatively, open the file in a current browser; Live Server is recommended for consistent browser storage behavior.
4. Choose **Create your first plan**.
5. Enter the exam/preparation heading, the first study date, and the number of days. Add an exam date if you know it.
6. Add topics. For each topic, enter its name, optionally add a subject, choose its plan day and study time, and write study notes or a guide. Add more rows with **＋ Topic**.
7. Save the plan. Select dates in the calendar to see their assigned topics. Use **Add topics** to add topics later.
8. Select **Open topic** to read its study guide and open its subtopic menu.
9. In the topic menu, add one subtopic for each smaller task you want to track (for example, a chapter, practice set, or revision activity).
10. When a subtopic is done, tick its checkbox and select an image in the file picker. It is not marked complete until its photo is selected and saved. The completion time is recorded by the browser.
11. Use the plan selector in the sidebar to switch plans. Use **Delete this plan** only when you want to permanently remove that plan and its saved proofs from this browser.

Existing plans that had a completed topic are kept: that previous completion and its photo are moved into a subtopic named **Previous completion**.

## Storage and backend

This version is a front-end-only website: it does **not** connect to Flask, MySQL, or any other backend. The HTML, CSS, and JavaScript files work together directly in the browser; no separate pages need backend routes to connect them. Plans and proof photos are stored in that browser's IndexedDB, so they remain available on that device/browser after closing the page, but they are not automatically backed up, shared with another device, or visible to other users. Clearing browser site data can remove them.

The app's existing `app.py` is for the loan portal and is deliberately unchanged. To support online accounts, cross-device syncing, or shared plans later, a backend would need new authenticated plan/topic endpoints and persistent photo storage; the current local-only data should not be treated as a cloud backup.

## Photo proof tips

Select an image file up to 10 MB. The page resizes the image to a maximum 1280-pixel side and saves a JPEG copy to reduce browser storage use. Use a photo you have permission to store. The photo stays in this browser profile; it is not uploaded to a server.

## If something does not work

- Use a current version of Chrome, Edge, or Firefox, and make sure browser site storage is enabled.
- If the page says browser storage is unavailable, try opening it through VS Code Live Server and reload.
- If saving a photo fails, choose a smaller image and try again.
- If you use a different browser or device, it has separate local data; this version does not sync plans between them.
