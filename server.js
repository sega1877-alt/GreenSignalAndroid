import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
const app=express(), root=path.dirname(fileURLToPath(import.meta.url)), port=process.env.PORT||3000;
app.use(express.static(path.join(root,"public")));
app.get("/api/status",(_req,res)=>res.json({ok:true,mode:"no-api"}));
app.get("*",(_req,res)=>res.sendFile(path.join(root,"public","index.html")));
app.listen(port,"0.0.0.0",()=>console.log("Crazy Time panel listening on "+port));
