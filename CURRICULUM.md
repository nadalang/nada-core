# NADA Practical Web Development Curriculum

**Online version:** [nadalang.org/curriculum](https://nadalang.org/curriculum)
**Author:** Christopher Shelley (programming since 2008; 2,000+ individual and classroom lessons taught; curriculum designer at German coding schools)

---

## Why this curriculum exists

Most introductory computer science courses spend months on abstract trivia, unnecessary math detours, or isolated syntax drills without giving learners a clear mental model of how real software works.

This curriculum is intentionally condensed, practical, and focused on de-escalation. Its goal is to help everyday people understand modern technology and build real full-stack web applications quickly.

Paired with NADA, the curriculum is being localized so learners can read both explanations and programming vocabulary in their own language and script while writing standard, canonical HTML, CSS, JavaScript, TypeScript, and SQL files.

---

## Core teaching principles

1. **Concept, then practical, every time:** Every module pairs a crisp mental model (what a protocol, server, or serialization actually is) with an immediate hands-on build.
2. **Compression over trivia:** Focus on the essential 2% of HTML, CSS (Flexbox in depth), and JavaScript that powers real applications instead of memorizing rarely used APIs.
3. **Build the same recognizable app three times:** Learners build an offline to-do app, then wire it to an HTTP API, then connect that server to a real SQL database. Repeating one familiar problem makes the purpose of every layer obvious.
4. **Understand first, add AI second:** Watching someone else work out at the gym does not make you fit. Learners complete the core track by hand first so they build real problem-solving intuition before integrating AI tools in the final stage.
5. **Real tools, canonical source:** Even when viewing localized vocabulary in NADA, every saved file is standard code that runs in normal browsers, Node.js, and Git.

---

## The three-stage syllabus

### Stage 1: Beginner (Foundations & the Web)
Build an unshakeable mental model of networks, documents, and code.

1. **Orientation & the core opening questions:** What is the internet? What is the web? What is an app, a document, a server, an API, a database, CRUD, and Node.js?
2. **Learning by doing vs. letting AI shortcut learning:** Why cognitive struggle creates real understanding, and how to pace AI usage.
3. **The internet, DNS, URLs & HTTP:** How machines talk over networks and why the web is fundamentally a user-experience layer over documents and protocols.
4. **First programming steps in JavaScript (with Python comparison):** Variables, functions, control flow, and seeing that programming concepts transfer across languages.
5. **First HTML & CSS page:** Content and structure in HTML, plus the essential 2% of CSS styling.
6. **Layout mastery with Flexbox:** Rebuilding a real-world app interface (such as a media player layout) cleanly with Flexbox.

### Stage 2: Intermediate (Servers, APIs, Git & Real Applications)
Move from static pages to running servers, version control, and testable interactive apps.

7. **Servers, HTTP routing, APIs & CRUD:** Writing your first server using Node.js's built-in `http` module with no magic frameworks.
8. **Version control & local setup:** Git fundamentals and organizing a real project.
9. **Modern JavaScript patterns:** Arrays, modules/imports, and destructuring.
10. **GitHub, deployment & simple CI/CD:** Publishing real code and shipping changes cleanly.
11. **Project 1: Offline to-do application:** Declarative rendering with template strings and clean state updates.
12. **Serialization, JSON, `localStorage` & introducing TypeScript:** Why JSON exists, persisting client state, and adding type safety.
13. **Testing fundamentals:** Writing simple automated checks so changes do not silently break behavior.

### Stage 3: Full-Stack & Beyond (Databases, Identity, React & Building Anything)
Connect frontend, backend, and relational storage cleanly, then branch into specialized platforms.

14. **Project 2 & 3: API-backed and SQL database-backed to-do app:** Connecting the frontend to your HTTP API and persisting data in SQL.
15. **Authentication & identity:** Sessions, passwords, and how login systems actually work.
16. **React, Vite & routing:** Component architecture, client/server rendering models, and routing.
17. **Architecture intuition:** Connecting moving parts across systems cleanly.
18. **Beyond standard web pages:** Mobile apps (Ionic), browser extensions, and HTML Canvas rendering.
19. **Working effectively with AI:** Bringing AI into your workflow productively once you can read, verify, and debug what it produces.

---

## How to use this curriculum with NADA today

1. Inspect your language pair on **[nadalang.org/#languages](https://nadalang.org/#languages)**. Stored mappings, native review and editor integration are checked separately.
2. Open **[web.nada.build](https://web.nada.build)** and verify the terms needed for your exercise.
3. Compare localized vocabulary with canonical source as you work.

This document is the public syllabus. Full lessons, exercises and their translations remain work for contributors.

---

## How to contribute to the curriculum

- **Teachers:** Pilot one module or exercise with students, note which localized terms clarify concepts and which cause confusion, and share consented feedback via GitHub Issues or [chris@nadalang.org](mailto:chris@nadalang.org).
- **Curriculum designers:** Suggest compact, self-contained exercises that run directly in `web.nada.build`, improve progression notes, or refine practice projects.
- **Translators & linguists:** Help localize module explanations and verify that lesson prose matches the exact localized tokens in NADA's mapping dataset.
