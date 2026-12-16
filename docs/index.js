const express = require("express");
const q = require("./lib/post-queue");
const { GitHubPagesClient, config } = require("./lib/github-pages-client");
const { publishDuePost } = require("./lib/github-pages-publisher");
const { publishResponse } = require("../shared/direct-publish.cjs");
const { sourceStatusesHandler } = require("../shared/source-statuses.cjs");
const wall = require("../shared/offpage-client.cjs");
const app = express(); app.use(express.json({ limit: "2mb" }));
const route = fn => async (req,res) => { try { await fn(req,res); } catch(e) { res.status(e.status >= 400 && e.status < 600 ? e.status : 500).json({ success:false, message:e.code ? e.message : "GitHub Pages operation failed; check configuration and queue storage." }); } };
app.get("/api/health", (_req,res) => { let configured = false; try { config(); configured = true; } catch {} res.json({ status: configured ? "ready" : "setup required", configured, platform:"github-pages" }); });
app.get("/api/auth/status", route(async (_req,res) => { const client = new GitHubPagesClient(); const uid = await client.me(); res.json({ connected:true, account:uid, message:"GitHub Pages API key authenticated." }); }));
app.get("/api/discover", route(async (_req,res) => res.json({ success:true, ...await new GitHubPagesClient().me() })));
app.get("/api/queue-status", route(async (_req,res) => res.json(await q.getQueueSummary())));
app.post("/api/queue/pause", route(async (_req,res) => { await q.setPublishingPaused(true); res.json(await q.getQueueSummary()); }));
app.post("/api/queue/resume", route(async (_req,res) => { await new GitHubPagesClient().me(); await q.setPublishingPaused(false); res.json(await q.getQueueSummary()); }));
app.post("/api/queue/manual", route(async (req,res) => { const result = await q.addPostToQueue(req.body || {}); res.status(result.duplicate ? 200 : 201).json({ success:true, ...result, queue:await q.getQueueSummary(), message:"Post queued for GitHub Pages publishing." }); }));
app.post("/api/queue/offpage", route(async (req,res) => {
  const sourceId = String(req.body?.sourceId || "").trim();
  if (!sourceId) return res.status(400).json({ success:false, message:"Source ID is required." });
  let post = await q.getPostBySourceId(sourceId);
  if (!post) { const article = await wall.getPublishableGuestPost(sourceId,"github-pages"); post = (await q.addPostToQueue({ ...article, metaDescription:article.excerpt })).post; }
  const result = await publishDuePost(post.id);
  const response = publishResponse(result, await q.getPostById(post.id), "GitHub Pages", "github_file_sha");
  res.status(response.statusCode).json(response.body);
}));
app.post("/api/queue/offpage/statuses", sourceStatusesHandler(q.getPostBySourceId,"github_file_sha","blog_url"));
app.get("/api/queue/offpage/:sourceId", route(async (req,res) => { const post=await q.getPostBySourceId(req.params.sourceId); res.json({ success:true, post }); }));
module.exports = { app };
