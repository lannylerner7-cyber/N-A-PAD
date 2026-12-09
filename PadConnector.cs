using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

internal static class PadConnector
{
    private static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    private const string ClockAck = "{\"type\":\"clockAck\"}\n";

    public static int Main(string[] args)
    {
        try
        {
            string address = args.Length > 0 ? args[0] : Environment.GetEnvironmentVariable("PAD_PUBLIC_URL");
            if (String.IsNullOrWhiteSpace(address))
            {
                Console.Write("Hosted N.A. Pad URL: ");
                address = Console.ReadLine();
            }
            Uri site;
            if (!Uri.TryCreate(address, UriKind.Absolute, out site) || site.AbsolutePath != "/" ||
                site.UserInfo.Length != 0 || site.Query.Length != 0 || site.Fragment.Length != 0 ||
                (site.Scheme != "https" && !(site.Scheme == "http" && site.IsLoopback)))
                throw new ArgumentException("Enter the root HTTPS address of the hosted pad.");
            return Run(site).GetAwaiter().GetResult();
        }
        catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }

    private static async Task<int> Run(Uri site)
    {
        int port = Int32.Parse(Environment.GetEnvironmentVariable("PAD_UNITY_PORT") ?? "8790");
        var listener = new TcpListener(IPAddress.Loopback, port);
        try { listener.Start(1); }
        catch (SocketException) { throw new IOException("Unity port " + port + " is occupied. Close the other N.A. Pad host or connector."); }
        Console.WriteLine("Waiting for Unity on this PC. Phone address: " + site);
        var target = new UriBuilder(site) { Scheme = site.Scheme == "https" ? "wss" : "ws", Port = site.Port, Path = "/game" }.Uri;
        while (true)
        {
            using (var local = await listener.AcceptTcpClientAsync())
            using (var remote = new ClientWebSocket())
            using (var cancel = new CancellationTokenSource())
            {
                local.NoDelay = true;
                remote.Options.SetRequestHeader("X-NA-Pad-Origin", site.GetLeftPart(UriPartial.Authority));
                if (site.IsLoopback) remote.Options.Proxy = null;
                string key = Environment.GetEnvironmentVariable("PAD_GAME_TOKEN");
                if (!String.IsNullOrEmpty(key)) remote.Options.SetRequestHeader("Authorization", "Bearer " + key);
                try
                {
                    cancel.CancelAfter(6000);
                    await remote.ConnectAsync(target, cancel.Token);
                    cancel.CancelAfter(Timeout.Infinite);
                    Console.WriteLine("Match connected. Press F8 in N.A. Football for the phone pairing code.");
                    var tcp = local.GetStream();
                    long lastResponse = Stopwatch.GetTimestamp();
                    Task fromHost = Receive(remote, tcp, () => Interlocked.Exchange(ref lastResponse, Stopwatch.GetTimestamp()), cancel.Token);
                    Task toHost = Send(remote, tcp, () => Stopwatch.GetTimestamp()-Interlocked.Read(ref lastResponse)>5L*Stopwatch.Frequency, cancel.Token);
                    Task completed = await Task.WhenAny(fromHost, toHost);
                    cancel.Cancel(); remote.Abort(); local.Close();
                    try { await Task.WhenAll(fromHost, toHost); } catch (Exception) { }
                    await completed;
                }
                catch (Exception e) { Console.Error.WriteLine("Match connection closed: " + e.Message); }
            }
            await Task.Delay(1000);
        }
    }

    private static async Task Send(ClientWebSocket remote, NetworkStream tcp, Func<bool> expired, CancellationToken token)
    {
        using (var reader = new StreamReader(tcp, Utf8, false, 4096, true))
        {
            Task<string> next = reader.ReadLineAsync();
            var clock = Stopwatch.StartNew();
            long nextClock = 0;
            while (!token.IsCancellationRequested)
            {
                if (expired()) throw new IOException("Hosted pad stopped responding.");
                if (clock.ElapsedMilliseconds >= nextClock)
                {
                    long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                    await Write(remote, "{\"type\":\"clock\",\"stamp\":" + now + "}", token);
                    nextClock = clock.ElapsedMilliseconds + 50;
                }
                if (next.IsCompleted)
                {
                    string line = await next;
                    if (line == null) return;
                    if (line.Length > 16384) throw new IOException("Oversize Unity message.");
                    await Write(remote, line, token);
                    next = reader.ReadLineAsync();
                }
                else await Task.WhenAny(next, Task.Delay((int)Math.Max(1, nextClock-clock.ElapsedMilliseconds), token));
            }
        }
    }

    private static Task Write(ClientWebSocket remote, string line, CancellationToken token)
    {
        return remote.SendAsync(new ArraySegment<byte>(Utf8.GetBytes(line+"\n")), WebSocketMessageType.Text, true, token);
    }

    private static async Task Receive(ClientWebSocket remote, NetworkStream tcp, Action received, CancellationToken token)
    {
        byte[] buffer = new byte[4096];
        using (var message = new MemoryStream())
        {
            while (!token.IsCancellationRequested)
            {
                var part = await remote.ReceiveAsync(new ArraySegment<byte>(buffer), token);
                if (part.MessageType == WebSocketMessageType.Close) return;
                received();
                message.Write(buffer, 0, part.Count);
                if (message.Length > 16384) throw new IOException("Oversize game message.");
                if (!part.EndOfMessage) continue;
                byte[] payload=message.ToArray();
                message.SetLength(0);
                if (Utf8.GetString(payload) != ClockAck) await tcp.WriteAsync(payload, 0, payload.Length, token);
            }
        }
    }
}
