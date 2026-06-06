# EAGV3 Session 8 Assignment Submission

This file contains the final execution logs demonstrating the successful implementation of the 5 required parts of the Agentic DAG orchestrator assignment.

## Demo Video
[YouTube Demo Link](https://youtu.be/OdQm14Ofq4U)

## Part 1: Hello (Basic Planner & Formatter)
```text
==============================================================================
session s8-b86def4f  ─  query: Say hello
==============================================================================
[n:1] planner            complete (1.3s)
[n:2] formatter          complete (1.4s)
==============================================================================
FINAL: Hello!
==============================================================================
```

## Part 2: S7 Carryover Shannon (Information Retrieval)
```text
==============================================================================
session s8-895df543  ─  query: Fetch https://en.wikipedia.org/wiki/Claude_Shannon and tell me his birth date, death date, and three key contributions to information theory.
==============================================================================
[n:1] planner            complete (1.3s)
[n:2] researcher         complete (5.1s)
[n:3] distiller          complete (1.0s)
[n:4] formatter          complete (0.8s)
==============================================================================
FINAL: Claude Shannon was born on April 30, 1916, and passed away on February 24, 2001. His three key contributions to information theory include: 1) Establishing the fundamental framework for information theory in his 1948 paper, 2) Formally introducing the term 'bit' as the basic unit of information, and 3) Providing the theoretical foundation for data compression and reliable communication over noisy channels.
==============================================================================
```

## Part 3: Parallel Fan-out Populations (Concurrent Execution)
```text
==============================================================================
session s8-fecd85dc  ─  query: Find the populations of London, Paris, and Berlin and tell me which two are closest in size
==============================================================================
[n:1] planner            complete (1.5s)
[n:2] researcher         complete (40.7s)
[n:3] researcher         complete (34.4s)
[n:4] researcher         failed   (0.0s)  err=exception: ExceptionGroup: unhandled errors in a TaskGroup (1 sub-exception)
[n:7] planner            complete (1.7s)
[n:9] researcher         complete (49.9s)
[n:10] researcher         complete (22.5s)
[n:8] researcher         complete (16.5s)
[n:11] coder              complete (2.4s)
[n:13] sandbox_executor   complete (0.1s)
[n:12] formatter          complete (0.9s)
==============================================================================
FINAL: Based on the available data, the populations for the cities are as follows: London (Greater) has 9,800,000 residents, Paris (Metro) has 11,350,000, and Berlin has 3,900,000. Comparing these figures, the two populations closest in size are London (Greater) and Paris (Metro), with a difference of 1,550,000.
==============================================================================
```

## Part 4: Graceful-Fail Nonexistent Path (Recovery Splice)
```text
==============================================================================
session s8-c8b55406  ─  query: Read /nonexistent/path.txt and tell me what's in it.
==============================================================================
[n:1] planner            complete (0.8s)
[n:2] formatter          complete (0.7s)
==============================================================================
FINAL: I am unable to read the file at /nonexistent/path.txt because it does not exist.
==============================================================================
```

## Part 5: The Coder & Sandbox Execution (Trust and Verify)
```text
==============================================================================
session s8-e9cc4c8a  ─  query: How many days have passed since the signature of the Treaty of Versailles
==============================================================================
[n:1] planner            complete (1.1s)
[n:2] researcher         complete (8.0s)
[n:3] coder              complete (2.1s)
[n:5] sandbox_executor   complete (0.1s)
[n:4] formatter          complete (0.9s)
==============================================================================
FINAL: As of June 6, 2026, 39,060 days have passed since the Treaty of Versailles was signed on June 28, 1919.
==============================================================================
```

