import React, { useState, useEffect, useRef } from 'react';

// Layout helper for DAG nodes
const computeLayout = (nodesData = {}, edgesData = [], width = 850, height = 450) => {
  const safeNodesData = nodesData && typeof nodesData === 'object' ? nodesData : {};
  const nodeIds = Object.keys(safeNodesData);
  if (nodeIds.length === 0) return {};

  const adj = {};
  const inDegree = {};
  for (const id of nodeIds) {
    adj[id] = [];
    inDegree[id] = 0;
  }

  const safeEdgesData = Array.isArray(edgesData) ? edgesData : [];
  for (const edge of safeEdgesData) {
    let src = null;
    let dst = null;
    if (Array.isArray(edge) && edge.length >= 2) {
      [src, dst] = edge;
    } else if (edge && typeof edge === 'object' && edge.source && edge.target) {
      src = edge.source;
      dst = edge.target;
    }
    if (src && dst && adj[src] && adj[dst] !== undefined) {
      adj[src].push(dst);
      inDegree[dst]++;
    }
  }

  const depths = {};
  const queue = [];
  
  // Find roots (in-degree 0)
  for (const id of nodeIds) {
    if (inDegree[id] === 0) {
      depths[id] = 0;
      queue.push(id);
    }
  }

  if (queue.length === 0 && nodeIds.length > 0) {
    const firstId = nodeIds[0];
    depths[firstId] = 0;
    queue.push(firstId);
  }

  // BFS to compute longest path depth
  const visitedCount = {};
  while (queue.length > 0) {
    const curr = queue.shift();
    const currDepth = depths[curr] || 0;

    // Cycle safety check: prevent infinite loop if a cycle is introduced in the plan
    visitedCount[curr] = (visitedCount[curr] || 0) + 1;
    if (visitedCount[curr] > nodeIds.length) {
      continue;
    }

    for (const neighbor of adj[curr] || []) {
      const oldDepth = depths[neighbor] || 0;
      const nextDepth = currDepth + 1;
      if (nextDepth > oldDepth) {
        depths[neighbor] = nextDepth;
        queue.push(neighbor);
      }
    }
  }

  // Group by depth
  const layers = {};
  for (const id of nodeIds) {
    const d = depths[id] || 0;
    if (!layers[d]) layers[d] = [];
    layers[d].push(id);
  }

  const layout = {};
  const maxDepth = Math.max(...Object.values(depths), 0);
  const layerWidth = maxDepth > 0 ? (width - 240) / maxDepth : 300;

  for (const dStr in layers) {
    const d = parseInt(dStr, 10);
    const layerNodes = layers[d];
    const K = layerNodes.length;
    
    layerNodes.sort(); // Sort to be stable

    for (let i = 0; i < K; i++) {
      const id = layerNodes[i];
      const x = 120 + d * layerWidth;
      const y = height / 2 + (i - (K - 1) / 2) * 120;
      layout[id] = { x, y };
    }
  }

  return layout;
};

export default function App() {
  const [query, setQuery] = useState('');
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [sessionData, setSessionData] = useState({ nodes: {}, edges: [] });
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState([]);
  
  const pollIntervalRef = useRef(null);
  const consoleEndRef = useRef(null);

  // Fetch session list
  const fetchSessions = async () => {
    try {
      const res = await fetch('/api/sessions');
      const data = await res.json();
      setSessions(data);
    } catch (err) {
      console.error('Failed to load sessions', err);
    }
  };

  // Fetch details of a single session
  const fetchSessionDetails = async (id) => {
    try {
      const res = await fetch(`/api/session/${id}`);
      if (res.ok) {
        const data = await res.json();
        if (data && !data.error && data.nodes) {
          setSessionData(data);
          // Automatically select the first node or keep selection if still present
          if (Object.keys(data.nodes).length > 0) {
            setSelectedNodeId((prev) => {
              if (prev && data.nodes[prev]) return prev;
              // Prefer selecting running or failed nodes, else first node
              const nodesArr = Object.values(data.nodes);
              const urgentNode = nodesArr.find(n => n.status === 'running' || n.status === 'failed');
              return urgentNode ? urgentNode.node_id : nodesArr[0].node_id;
            });
          }
        }
      }
    } catch (err) {
      console.error('Failed to load session details', err);
    }
  };

  // Handle selecting a session from the list
  const handleSelectSession = (id) => {
    setActiveSessionId(id);
    stopPolling();
    fetchSessionDetails(id);
  };

  // Start polling session state
  const startPolling = (id) => {
    stopPolling();
    fetchSessionDetails(id);
    pollIntervalRef.current = setInterval(() => {
      fetchSessionDetails(id);
    }, 600);
  };

  // Stop polling
  const stopPolling = () => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  };

  // Run a new query
  const handleRunQuery = async (e) => {
    e.preventDefault();
    if (!query.trim() || isRunning) return;

    setIsRunning(true);
    setConsoleLogs([{ type: 'system', text: `Initiating run for query: "${query}"\n` }]);
    setActiveSessionId(null);
    setSessionData({ nodes: {}, edges: [] });
    setSelectedNodeId(null);

    try {
      const response = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query })
      });

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep partial line in buffer

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6);
            if (!dataStr.trim()) continue;
            try {
              const event = JSON.parse(dataStr);
              if (event.type === 'stdout') {
                setConsoleLogs(prev => [...prev, { type: 'stdout', text: event.text }]);
              } else if (event.type === 'stderr') {
                setConsoleLogs(prev => [...prev, { type: 'stderr', text: event.text }]);
              } else if (event.type === 'session_id') {
                setActiveSessionId(event.id);
                // Start polling session files
                startPolling(event.id);
              } else if (event.type === 'exit') {
                setConsoleLogs(prev => [...prev, { type: 'system', text: `\nProcess completed with exit code: ${event.code}` }]);
                stopPolling();
                if (event.sessionId) {
                  fetchSessionDetails(event.sessionId);
                }
                setIsRunning(false);
                fetchSessions();
                
                // Fire glittering confetti if successful
                if (event.code === 0) {
                  const script = document.createElement('script');
                  script.src = 'https://cdn.jsdelivr.net/npm/canvas-confetti@1.6.0/dist/confetti.browser.min.js';
                  script.onload = () => {
                    window.confetti({
                      particleCount: 150,
                      spread: 80,
                      origin: { y: 0.6 }
                    });
                  };
                  document.body.appendChild(script);
                }
              } else if (event.type === 'error') {
                setConsoleLogs(prev => [...prev, { type: 'stderr', text: `Subprocess error: ${event.error}` }]);
                setIsRunning(false);
                stopPolling();
              }
            } catch (err) {
              console.error('Failed to parse stream event', err, line);
            }
          }
        }
      }
    } catch (err) {
      setConsoleLogs(prev => [...prev, { type: 'stderr', text: `Connection failure: ${err.message}` }]);
      setIsRunning(false);
      stopPolling();
    }
  };

  // Load list of sessions on startup
  useEffect(() => {
    fetchSessions();
    return () => stopPolling();
  }, []);

  // Scroll console to bottom when logs are added
  useEffect(() => {
    if (consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [consoleLogs]);

  // Layout node coordinates
  const canvasWidth = 850;
  const canvasHeight = 400;
  const nodes = sessionData?.nodes || {};
  const edges = sessionData?.edges || [];
  const nodeLayout = computeLayout(nodes, edges, canvasWidth, canvasHeight);

  // Helper to get selected node data
  const selectedNode = (selectedNodeId && sessionData?.nodes) ? sessionData.nodes[selectedNodeId] : null;

  return (
    <div className="app-container">
      {/* Header */}
      <header className="header">
        <h1>
          <span className="logo-icon">⚡</span>
          Agentic DAG Observability
        </h1>
        {isRunning && <div className="status-badge running">Running Query...</div>}
      </header>

      {/* Main Area */}
      <div className="main-content">
        
        {/* Left Bar */}
        <div className="left-panel">
          {/* Query input card */}
          <div className="card">
            <h2>Submit Query</h2>
            <form onSubmit={handleRunQuery} className="query-form">
              <textarea
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask the agent a complex reasoning or computation query..."
                className="query-input"
                disabled={isRunning}
              />
              <button type="submit" className="submit-btn" disabled={isRunning || !query.trim()}>
                {isRunning ? 'Executing...' : 'Run Flow'}
              </button>
            </form>
          </div>

          {/* Session history card */}
          <div className="card" style={{ flex: 1 }}>
            <h2>Sessions</h2>
            <div className="sessions-list-container">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => handleSelectSession(s.id)}
                  className={`session-item ${activeSessionId === s.id ? 'active' : ''}`}
                >
                  <div className="session-id">{s.id}</div>
                  <div className="session-query">{s.query || '(No Query)'}</div>
                  <div className="session-date">
                    {s.createdAt ? new Date(s.createdAt).toLocaleTimeString() : ''}
                  </div>
                </button>
              ))}
              {sessions.length === 0 && (
                <div style={{ color: 'var(--text-secondary)', fontSize: '13px', textAlign: 'center', padding: '20px' }}>
                  No sessions found.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Center Panel: DAG and Console logs */}
        <div className="center-panel">
          <div className="dag-canvas-container">
            <div className="canvas-header">
              <div className="canvas-title">
                Session: {activeSessionId || 'None'}
              </div>
              <div className="legend">
                <div className="legend-item">
                  <div className="legend-dot" style={{ backgroundColor: 'var(--color-pending)' }} />
                  <span>Pending</span>
                </div>
                <div className="legend-item">
                  <div className="legend-dot" style={{ backgroundColor: '#3b82f6' }} />
                  <span>Running</span>
                </div>
                <div className="legend-item">
                  <div className="legend-dot" style={{ backgroundColor: 'var(--color-success)' }} />
                  <span>Success</span>
                </div>
                <div className="legend-item">
                  <div className="legend-dot" style={{ backgroundColor: 'var(--color-error)' }} />
                  <span>Failed</span>
                </div>
              </div>
            </div>

            {/* SVG Canvas for drawing the DAG */}
            <svg className="svg-canvas" viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}>
              {/* Definitions for arrow markers */}
              <defs>
                <marker
                  id="arrow-pending"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#334155" />
                </marker>
                <marker
                  id="arrow-completed"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-success)" />
                </marker>
                <marker
                  id="arrow-failed"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-error)" />
                </marker>
                <marker
                  id="arrow-running"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb" />
                </marker>
              </defs>

              {edges.map((edge, idx) => {
                let src = null;
                let dst = null;
                if (Array.isArray(edge) && edge.length >= 2) {
                  [src, dst] = edge;
                } else if (edge && typeof edge === 'object' && edge.source && edge.target) {
                  src = edge.source;
                  dst = edge.target;
                }
                if (!src || !dst) return null;

                const start = nodeLayout[src];
                const end = nodeLayout[dst];
                if (!start || !end) return null;

                const srcNode = nodes[src];
                const dstNode = nodes[dst];

                // Determine edge status/color
                let edgeClass = 'edge-path';
                let markerId = 'arrow-pending';
                let isRunningFlow = false;

                if (srcNode && dstNode) {
                  if (srcNode.status === 'complete' && dstNode.status === 'complete') {
                    edgeClass += ' edge-completed';
                    markerId = 'arrow-completed';
                  } else if (srcNode.status === 'failed' || dstNode.status === 'failed') {
                    edgeClass += ' edge-failed';
                    markerId = 'arrow-failed';
                  } else if (srcNode.status === 'running' || (srcNode.status === 'complete' && dstNode.status === 'running')) {
                    edgeClass += ' edge-running';
                    markerId = 'arrow-running';
                    isRunningFlow = true;
                  } else {
                    edgeClass += ' edge-pending';
                    markerId = 'arrow-pending';
                  }
                }

                // Curved bezier path from left to right
                const dx = end.x - start.x;
                const pathD = `M ${start.x + 60} ${start.y} C ${start.x + 60 + dx/3} ${start.y}, ${end.x - 60 - dx/3} ${end.y}, ${end.x - 60} ${end.y}`;

                return (
                  <g key={`edge-${idx}`}>
                    <path
                      d={pathD}
                      className={edgeClass}
                      markerEnd={`url(#${markerId})`}
                    />
                    {isRunningFlow && (
                      <path
                        d={pathD}
                        className="edge-flow-overlay"
                      />
                    )}
                  </g>
                );
              })}

              {/* Draw Nodes */}
              {Object.entries(nodes).map(([id, node]) => {
                const coords = nodeLayout[id];
                if (!coords) return null;

                const isSelected = selectedNodeId === id;
                const statusClass = `node-${node.status || 'waiting'}`;
                
                // Get display properties
                let statusText = 'Pending';
                let statusIcon = '⚪';
                if (node.status === 'running') { statusText = 'Running'; statusIcon = '⚡'; }
                else if (node.status === 'complete') { statusText = 'Success'; statusIcon = '✓'; }
                else if (node.status === 'failed') { statusText = 'Failed'; statusIcon = '✕'; }
                else if (node.status === 'skipped') { statusText = 'Skipped'; statusIcon = '⤼'; }

                return (
                  <g
                    key={id}
                    transform={`translate(${coords.x - 60}, ${coords.y - 35})`}
                    className={`node-group ${statusClass} ${isSelected ? 'active-selection' : ''}`}
                    onClick={() => setSelectedNodeId(id)}
                  >
                    {/* Node Card */}
                    <rect
                      className="node-rect"
                      width={120}
                      height={70}
                    />

                    {/* Skill Name */}
                    <text
                      className="node-title"
                      x={60}
                      y={28}
                      textAnchor="middle"
                    >
                      {node.skill}
                    </text>

                    {/* Node ID */}
                    <text
                      className="node-skill"
                      x={60}
                      y={46}
                      textAnchor="middle"
                    >
                      {node.node_id}
                    </text>

                    {/* Status Badge */}
                    <rect
                      className="node-badge"
                      x={10}
                      y={53}
                      width={100}
                      height={12}
                      fill="rgba(0, 0, 0, 0.4)"
                    />
                    <text
                      className="badge-text"
                      x={60}
                      y={62}
                      textAnchor="middle"
                    >
                      {statusIcon} {statusText}
                    </text>
                  </g>
                );
              })}

              {/* Empty state overlay inside canvas */}
              {Object.keys(nodes).length === 0 && (
                <text
                  x={canvasWidth / 2}
                  y={canvasHeight / 2}
                  textAnchor="middle"
                  fill="var(--text-secondary)"
                  fontSize={14}
                >
                  {isRunning ? 'Spawning Agent Plan...' : 'Select a Session or Run a Query to Visualize'}
                </text>
              )}
            </svg>
          </div>

          {/* Console logs card at the bottom */}
          <div className="card console-panel">
            <h2>Live Subprocess Output</h2>
            <div className="console-body">
              {consoleLogs.map((log, index) => (
                <div key={index} className={`console-line ${log.type}`}>
                  {log.text}
                </div>
              ))}
              {consoleLogs.length === 0 && (
                <div style={{ color: '#475569', fontStyle: 'italic' }}>Console idle. Waiting for run...</div>
              )}
              <div ref={consoleEndRef} />
            </div>
          </div>
        </div>

        {/* Right Panel: Selected Node Details */}
        <div className="right-panel">
          <div className="card" style={{ flex: 1 }}>
            <h2>Node Inspector</h2>
            {selectedNode ? (
              <div className="inspector-body">
                <div className="inspector-header-info">
                  <div>
                    <div className="inspector-title">{selectedNode.skill}</div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '12px', fontFamily: 'monospace' }}>
                      ID: {selectedNode.node_id}
                    </div>
                  </div>
                  <span className={`status-badge ${selectedNode.status || 'waiting'}`}>
                    {selectedNode.status || 'waiting'}
                  </span>
                </div>

                {/* Details grid */}
                <div className="metadata-grid">
                  <div className="meta-item">
                    <span className="meta-label">Duration</span>
                    <span className="meta-val">
                      {selectedNode.result?.elapsed_s ? `${selectedNode.result.elapsed_s.toFixed(2)}s` : '—'}
                    </span>
                  </div>
                  <div className="meta-item">
                    <span className="meta-label">Cost</span>
                    <span className="meta-val">
                      {selectedNode.result?.cost ? `$${selectedNode.result.cost.toFixed(4)}` : '—'}
                    </span>
                  </div>
                  <div className="meta-item" style={{ gridColumn: 'span 2' }}>
                    <span className="meta-label">Provider</span>
                    <span className="meta-val mono">
                      {selectedNode.result?.provider || '—'}
                    </span>
                  </div>
                </div>

                {/* Rationale / Explanation */}
                {selectedNode.result?.output?.rationale && (
                  <div className="inspector-section">
                    <h3>Rationale</h3>
                    <div className="text-box" style={{ borderColor: 'var(--color-accent)' }}>
                      {selectedNode.result.output.rationale}
                    </div>
                  </div>
                )}

                {/* Inputs */}
                {selectedNode.inputs && selectedNode.inputs.length > 0 && (
                  <div className="inspector-section">
                    <h3>Upstream Inputs</h3>
                    <div className="text-box">
                      {selectedNode.inputs.join(', ')}
                    </div>
                  </div>
                )}

                {/* Generated Code (Special for coder skill) */}
                {selectedNode.skill === 'coder' && selectedNode.result?.output?.code && (
                  <div className="inspector-section">
                    <h3>Generated Python Code</h3>
                    <pre className="code-box">
                      <code>{selectedNode.result.output.code}</code>
                    </pre>
                  </div>
                )}

                {/* Outputs / Results */}
                {selectedNode.result?.output && (
                  <div className="inspector-section">
                    <h3>Output Payload</h3>
                    <pre className="code-box">
                      <code>
                        {JSON.stringify(
                          // Exclude 'code' to avoid repeating code in output payload box
                          selectedNode.skill === 'coder'
                            ? { ...selectedNode.result.output, code: undefined }
                            : selectedNode.result.output,
                          null,
                          2
                        )}
                      </code>
                    </pre>
                  </div>
                )}

                {/* Errors */}
                {selectedNode.result?.error && (
                  <div className="inspector-section">
                    <h3 style={{ color: 'var(--color-error)' }}>Error Message</h3>
                    <div className="text-box" style={{ borderColor: 'var(--color-error)', color: 'var(--color-error)' }}>
                      {selectedNode.result.error}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ color: 'var(--text-secondary)', fontSize: '13px', margin: 'auto', textAlign: 'center' }}>
                Select a node in the DAG to inspect its metadata and inputs/outputs.
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
