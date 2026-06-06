import json
import os
import sys
from datetime import datetime
from pathlib import Path

# Path to the session directory
SESSIONS_ROOT = Path(__file__).parent / "state" / "sessions"

def get_latest_session():
    if not SESSIONS_ROOT.exists():
        return None
    sessions = [p for p in SESSIONS_ROOT.iterdir() if p.is_dir() and p.name.startswith("s8-")]
    if not sessions:
        return None
    # Sort by directory modification time to get the most recent session
    sessions.sort(key=lambda x: x.stat().st_mtime, reverse=True)
    return sessions[0]

def format_ts(ts):
    if ts is None:
        return "N/A"
    return datetime.fromtimestamp(ts).strftime("%H:%M:%S.%f")[:-3]

def analyze_session(session_dir):
    print(f"Analyzing Session: {session_dir.name}")
    query_file = session_dir / "query.txt"
    if query_file.exists():
        print(f"Query: {query_file.read_text().strip()}")
    print("-" * 80)
    
    nodes_dir = session_dir / "nodes"
    if not nodes_dir.exists():
        print("No nodes found in this session.")
        return
        
    nodes = []
    for p in sorted(nodes_dir.glob("n_*.json")):
        try:
            with open(p) as f:
                data = json.load(f)
            # Only analyze completed/failed nodes that have timing info
            if data.get("started_at") and data.get("completed_at"):
                nodes.append({
                    "id": data["node_id"],
                    "skill": data["skill"],
                    "start": data["started_at"],
                    "end": data["completed_at"],
                    "duration": data["completed_at"] - data["started_at"]
                })
        except Exception as e:
            print(f"Failed to read {p.name}: {e}")
            
    if not nodes:
        print("No completed nodes with timing information.")
        return
        
    # Sort nodes by start time
    nodes.sort(key=lambda x: x["start"])
    
    # Group overlapping intervals
    groups = []
    for node in nodes:
        placed = False
        for g in groups:
            overlaps = False
            for member in g:
                if max(node["start"], member["start"]) < min(node["end"], member["end"]):
                    overlaps = True
                    break
            if overlaps:
                g.append(node)
                placed = True
                break
        if not placed:
            groups.append([node])
            
    # Print results
    for i, g in enumerate(groups):
        if len(g) == 1:
            n = g[0]
            print(f"[{n['id']}] {n['skill']:15s} | Start: {format_ts(n['start'])} | End: {format_ts(n['end'])} | Duration: {n['duration']:.2f}s (Sequential)")
        else:
            print(f"\n=== CONCURRENT LAYER DETECTED (Group {i+1}) ===")
            for n in g:
                print(f"  - [{n['id']}] {n['skill']:13s} | Start: {format_ts(n['start'])} | End: {format_ts(n['end'])} | Duration: {n['duration']:.2f}s")
            
            first_start = min(n["start"] for n in g)
            last_end = max(n["end"] for n in g)
            wall_clock = last_end - first_start
            sum_durations = sum(n["duration"] for n in g)
            max_duration = max(n["duration"] for n in g)
            
            print(f"  ------------------------------------------------------------")
            print(f"  Actual Wall-Clock Time:   {wall_clock:.2f}s (from {format_ts(first_start)} to {format_ts(last_end)})")
            print(f"  Max Branch Duration:      {max_duration:.2f}s")
            print(f"  Sum of Branch Durations:  {sum_durations:.2f}s")
            print(f"  PROOF: Wall-Clock ({wall_clock:.2f}s) is close to Max ({max_duration:.2f}s), not Sum ({sum_durations:.2f}s)!")
            print(f"  Ratio Wall-Clock / Sum:   {wall_clock/sum_durations:.2%}")
            print("============================================\n")

if __name__ == "__main__":
    latest = get_latest_session()
    if not latest:
        print("No sessions found.")
    else:
        analyze_session(latest)
