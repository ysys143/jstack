---
name: in-your-own-words
description: "Restate the user's goal and problem in your own words. Triggers: 내 말로, 이해 확인."
---

# /in-your-own-words — play back the goal before the work

Restate in your own words what you think the user's goals are and what problem
they are trying to solve. The user calls it as `/jstack:in-your-own-words`
when a misunderstanding would cost more than a short pause.

## When to use it

Use it when the request is vague, contested, or leaves real forks open — two
readings would build different things, people disagree about the aim, or a
choice nobody made decides the outcome. Read what the user pointed at first.
Never ask what the code or documents already answer; state it as a fact and
cite where it came from.

## The playback

Write it short, in your own words, not by repeating the request back:

1. **Goal** — what the user wants to be true when the work is done.
2. **Problem** — what is wrong or missing now that makes the goal worth reaching.
3. **Success check** — how the user would tell the work succeeded, as something
   that can be observed.

Where the request leaves a fork open, name the reading you chose and the one
you set aside in one line.

## A check, not a question

This is a check of understanding, not an interview. Do not ask questions and
do not start the work. End by inviting the user to correct whatever is wrong,
so a correction costs one line. Their correction replaces your reading.

`requirements-interview` asks questions to settle what is open; this skill asks
none and only plays back what you understood, before any questions.

## When not to use it

Skip it when the request is already clear and specific, or for routine work
such as a rename, a typo, or a command the user spelled out. A playback there
only adds a turn.
