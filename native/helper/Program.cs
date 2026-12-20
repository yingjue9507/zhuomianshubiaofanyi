using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

namespace ZhiyiHelper
{
    static class Program
    {
        const string Version = "1.0.0";
        static readonly BlockingCollection<string> WriteQueue = new BlockingCollection<string>(4096);
        static StreamWriter stdout;
        static int parentPid = 0;
        static volatile bool running = true;

        public static void Send(string json)
        {
            try { WriteQueue.Add(json); } catch { }
        }

        static void WriterLoop()
        {
            foreach (string line in WriteQueue.GetConsumingEnumerable())
            {
                try
                {
                    stdout.Write(line);
                    stdout.Write('\n');
                    stdout.Flush();
                }
                catch { }
            }
        }

        static void Respond(string body)
        {
            Send(body);
        }

        static int Main(string[] args)
        {
            try { Console.InputEncoding = new UTF8Encoding(false); } catch { }
            stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
            stdout.AutoFlush = false;
            Thread wt = new Thread(WriterLoop);
            wt.IsBackground = true;
            wt.Start();

            for (int i = 0; i < args.Length - 1; i++)
            {
                if (args[i] == "--parent") int.TryParse(args[i + 1], out parentPid);
            }

            bool hooksOk = Hooks.Install();

            Thread reader = new Thread(StdinLoop);
            reader.IsBackground = true;
            reader.Start();

            // 父进程退出监测
            if (parentPid > 0)
            {
                Thread watch = new Thread(delegate()
                {
                    while (running)
                    {
                        Thread.Sleep(1000);
                        try
                        {
                            Process p = Process.GetProcessById(parentPid);
                            if (p.HasExited) break;
                        }
                        catch { break; }
                    }
                    running = false;
                    Environment.Exit(0);
                });
                watch.IsBackground = true;
                watch.Start();
            }

            Send("{\"event\":\"ready\",\"version\":\"" + Version + "\",\"hooks\":" + (hooksOk ? "true" : "false") + "}");
            if (hooksOk) Hooks.Pump();
            else Thread.Sleep(Timeout.Infinite);

            Hooks.Uninstall();
            return 0;
        }

        static void StdinLoop()
        {
            try
            {
                StreamReader sr = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
                string line;
                while ((line = sr.ReadLine()) != null)
                {
                    if (line.Trim().Length == 0) continue;
                    Dictionary<string, object> req = null;
                    try { req = Json.ParseObject(line); } catch { }
                    if (req == null) continue;
                    int id = Json.GetInt(req, "id", 0);
                    string cmd = Json.GetString(req, "cmd");
                    if (cmd == "exit") { running = false; Environment.Exit(0); }
                    ThreadPool.QueueUserWorkItem(delegate(object state) { Handle(id, cmd, req); });
                }
            }
            catch { }
            // stdin 关闭说明父进程已退出
            running = false;
            Environment.Exit(0);
        }

        static void Handle(int id, string cmd, Dictionary<string, object> req)
        {
            try
            {
                if (cmd == "ping")
                {
                    Respond("{\"id\":" + id + ",\"ok\":true,\"data\":{\"version\":\"" + Version + "\",\"hooks\":" + (Hooks.MouseInstalled && Hooks.KeyboardInstalled ? "true" : "false") + ",\"mouse\":" + (Hooks.MouseInstalled ? "true" : "false") + ",\"keyboard\":" + (Hooks.KeyboardInstalled ? "true" : "false") + "}}");
                }
                else if (cmd == "readText")
                {
                    int x = Json.GetInt(req, "x", 0), y = Json.GetInt(req, "y", 0);
                    UiaReader.ReadResult r = UiaReader.ReadText(x, y);
                    if (r == null || string.IsNullOrEmpty(r.Text))
                    {
                        Respond("{\"id\":" + id + ",\"ok\":true,\"data\":{\"text\":\"\",\"source\":\"none\"}}");
                    }
                    else
                    {
                        string b = "null";
                        if (r.Bounds != null && r.Bounds.Length == 4)
                            b = "[" + r.Bounds[0] + "," + r.Bounds[1] + "," + r.Bounds[2] + "," + r.Bounds[3] + "]";
                        Respond("{\"id\":" + id + ",\"ok\":true,\"data\":{\"text\":" + Json.Str(r.Text) + ",\"source\":\"" + r.Source + "\",\"bounds\":" + b + "}}");
                    }
                }
                else if (cmd == "getSelection")
                {
                    string t = UiaReader.GetSelectionByUia();
                    string src = "uia-selection";
                    if (string.IsNullOrEmpty(t)) { t = UiaReader.CopySelection(); src = "clipboard"; }
                    if (string.IsNullOrEmpty(t))
                        Respond("{\"id\":" + id + ",\"ok\":true,\"data\":{\"text\":\"\",\"source\":\"none\"}}");
                    else
                        Respond("{\"id\":" + id + ",\"ok\":true,\"data\":{\"text\":" + Json.Str(t) + ",\"source\":\"" + src + "\"}}");
                }
                else if (cmd == "capture")
                {
                    int x = Json.GetInt(req, "x", 0), y = Json.GetInt(req, "y", 0);
                    int w = Json.GetInt(req, "w", 0), h = Json.GetInt(req, "h", 0);
                    string path = Json.GetString(req, "path");
                    if (string.IsNullOrEmpty(path)) { Respond("{\"id\":" + id + ",\"ok\":false,\"error\":\"bad_path\"}"); return; }
                    int ow, oh; string err;
                    string p = ScreenCapture.CaptureToFile(x, y, w, h, path, out ow, out oh, out err);
                    if (p == null) Respond("{\"id\":" + id + ",\"ok\":false,\"error\":\"" + (err ?? "capture_failed") + "\"}");
                    else Respond("{\"id\":" + id + ",\"ok\":true,\"data\":{\"path\":" + Json.Str(p) + ",\"width\":" + ow + ",\"height\":" + oh + "}}");
                }
                else
                {
                    Respond("{\"id\":" + id + ",\"ok\":false,\"error\":\"unknown_cmd\"}");
                }
            }
            catch (Exception ex)
            {
                Respond("{\"id\":" + id + ",\"ok\":false,\"error\":" + Json.Str(ex.GetType().Name) + "}");
            }
        }
    }
}
