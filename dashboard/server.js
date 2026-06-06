const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

const SESSIONS_DIR = path.resolve(__dirname, '../code/state/sessions');
const PYTHON_PATH = path.resolve(__dirname, '../code/.venv/bin/python3');
const FLOW_PY_PATH = path.resolve(__dirname, '../code/flow.py');

// Get padding for node file names (e.g. n:1 -> n_001.json)
function getNodeFilename(nodeId) {
  const match = nodeId.match(/^n:(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return `n_${String(num).padStart(3, '0')}.json`;
}

// Map filenames back to node IDs (n_001.json -> n:1)
function getNodeIdFromFilename(filename) {
  const match = filename.match(/^n_(\d+)\.json$/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return `n:${num}`;
}

// List all sessions
app.get('/api/sessions', (req, res) => {
  try {
    if (!fs.existsSync(SESSIONS_DIR)) {
      return res.json([]);
    }

    const items = fs.readdirSync(SESSIONS_DIR);
    const sessions = [];

    for (const item of items) {
      const sessionPath = path.join(SESSIONS_DIR, item);
      if (fs.statSync(sessionPath).isDirectory()) {
        let query = '';
        let createdAt = null;

        // Try to read query.txt
        const queryFile = path.join(sessionPath, 'query.txt');
        if (fs.existsSync(queryFile)) {
          query = fs.readFileSync(queryFile, 'utf8').trim();
        }

        // Try to read folder creation time
        const stats = fs.statSync(sessionPath);
        createdAt = stats.birthtime;

        sessions.push({
          id: item,
          query,
          createdAt
        });
      }
    }

    // Sort by creation date descending
    sessions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(sessions);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to list sessions' });
  }
});

// Read details of a specific session
app.get('/api/session/:id', (req, res) => {
  const sessionId = req.params.id;
  const sessionPath = path.join(SESSIONS_DIR, sessionId);

  if (!fs.existsSync(sessionPath)) {
    return res.status(404).json({ error: 'Session not found' });
  }

  try {
    let query = '';
    const queryFile = path.join(sessionPath, 'query.txt');
    if (fs.existsSync(queryFile)) {
      query = fs.readFileSync(queryFile, 'utf8').trim();
    }

    // Read graph.json
    let graphData = { nodes: [], edges: [] };
    const graphFile = path.join(sessionPath, 'graph.json');
    if (fs.existsSync(graphFile)) {
      try {
        const fileContent = fs.readFileSync(graphFile, 'utf8');
        graphData = JSON.parse(fileContent);
      } catch (e) {
        console.warn('Failed to parse graph.json, returning empty graph structure', e);
      }
    }

    // Read node JSON files
    const nodesDir = path.join(sessionPath, 'nodes');
    const nodes = {};
    if (fs.existsSync(nodesDir)) {
      const nodeFiles = fs.readdirSync(nodesDir);
      for (const file of nodeFiles) {
        const nid = getNodeIdFromFilename(file);
        if (nid) {
          try {
            const fileContent = fs.readFileSync(path.join(nodesDir, file), 'utf8');
            nodes[nid] = JSON.parse(fileContent);
          } catch (e) {
            // File might be in the middle of being written, ignore or return partial state
            nodes[nid] = { status: 'writing' };
          }
        }
      }
    }

    // Build lists of edges
    let edges = [];
    const rawEdges = (graphData && (graphData.edges || graphData.links)) || [];
    if (Array.isArray(rawEdges)) {
      edges = rawEdges.map(edge => {
        if (Array.isArray(edge)) {
          return [edge[0], edge[1]];
        } else if (edge && edge.source && edge.target) {
          return [edge.source, edge.target];
        }
        return null;
      }).filter(Boolean);
    }

    res.json({
      session_id: sessionId,
      query,
      nodes,
      edges,
      rawGraph: graphData
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to read session details' });
  }
});

// Run a query (spawns flow.py as subprocess)
app.post('/api/run', (req, res) => {
  const { query } = req.body;
  if (!query) {
    return res.status(400).json({ error: 'Query is required' });
  }

  console.log(`Starting run for query: "${query}"`);

  // We set up a server-sent events stream or chunked response to send output in real-time
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const child = spawn(PYTHON_PATH, ['-u', FLOW_PY_PATH, query], {
    cwd: path.resolve(__dirname, '../code')
  });

  let activeSessionId = null;

  child.stdout.on('data', (data) => {
    const text = data.toString();
    res.write(`data: ${JSON.stringify({ type: 'stdout', text })}\n\n`);

    // Look for the session ID in stdout, e.g. "session s8-edb6d650"
    const match = text.match(/session\s+(s8-[a-f0-9]+)/);
    if (match) {
      activeSessionId = match[1];
      res.write(`data: ${JSON.stringify({ type: 'session_id', id: activeSessionId })}\n\n`);
    }
  });

  child.stderr.on('data', (data) => {
    const text = data.toString();
    res.write(`data: ${JSON.stringify({ type: 'stderr', text })}\n\n`);
  });

  child.on('close', (code) => {
    console.log(`Process exited with code ${code}`);
    res.write(`data: ${JSON.stringify({ type: 'exit', code, sessionId: activeSessionId })}\n\n`);
    res.end();
  });

  child.on('error', (err) => {
    console.error('Subprocess spawn error:', err);
    res.write(`data: ${JSON.stringify({ type: 'error', error: err.message })}\n\n`);
    res.end();
  });
});

app.listen(PORT, () => {
  console.log(`Local API Server running on http://localhost:${PORT}`);
});
