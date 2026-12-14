using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("ProfessorAI")]
[assembly: System.Reflection.AssemblyVersion("0.1.0.0")]

sealed class ProfessorAI : Form
{
    static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ProfessorAI");
    static readonly string KeyFile = Path.Combine(Data, "nvidia.bin");
    readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill, Visible = false };
    readonly Process server = new Process();
    readonly Label loading = new Label { Text = "Opening ProfessorAI…", Dock = DockStyle.Fill,
        ForeColor = Color.Lavender, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 16) };
    bool closing, started;
    string origin;

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle, int mode);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main()
    {
        bool first;
        using (var mutex = new Mutex(true, @"Local\ProfessorAI.Windows", out first))
        {
            if (!first)
            {
                foreach (var p in Process.GetProcessesByName("ProfessorAI"))
                {
                    var h = p.MainWindowHandle;
                    if (h == IntPtr.Zero) continue;
                    if (IsIconic(h)) ShowWindow(h, 9);
                    SetForegroundWindow(h);
                }
                return;
            }
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.Run(new ProfessorAI());
        }
    }

    ProfessorAI()
    {
        Text = "ProfessorAI";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = browser.DefaultBackgroundColor = Color.FromArgb(16,17,24);
        MinimumSize = new Size(760,520);
        WindowState = FormWindowState.Maximized;
        Controls.Add(loading);
        Controls.Add(browser);
    }

    static bool GlobalKey()
    {
        return !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("NVIDIA_API_KEY")) ||
               !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("PROVIDER_API_KEY"));
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            Directory.CreateDirectory(Data);
            var info = new ProcessStartInfo(Path.Combine(Application.StartupPath, @"runtime\python.exe"),
                "-X utf8 -B -m backend.app.desktop") {
                WorkingDirectory = Data, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true
            };
            if (!GlobalKey() && File.Exists(KeyFile))
            {
                try {
                    info.EnvironmentVariables["NVIDIA_API_KEY"] = Encoding.UTF8.GetString(
                        ProtectedData.Unprotect(File.ReadAllBytes(KeyFile), null, DataProtectionScope.CurrentUser));
                } catch (CryptographicException) {
                    MessageBox.Show("Windows could not unlock your saved key. Choose NVIDIA key to replace it.", Text);
                }
            }
            server.StartInfo = info;
            server.Start();
            started = true;
            var ready = server.StandardOutput.ReadLineAsync();
            var web = CoreWebView2Environment.CreateAsync(null, Path.Combine(Data,"WebView2"));
            if (await Task.WhenAny(ready, Task.Delay(90000)) != ready)
                throw new TimeoutException("The local tutor took too long to start.");
            var result = await ready;
            int port;
            if (result == null || !result.StartsWith("ready=") || !int.TryParse(result.Substring(6), out port))
                throw new Exception("The local tutor could not start.");
            origin = "http://127.0.0.1:" + port + "/";
            var env = await web;
            if (closing) return;
            await browser.EnsureCoreWebView2Async(env);
            if (closing) return;
            var view = browser.CoreWebView2;
            view.Settings.AreHostObjectsAllowed = false;
            view.Settings.IsPasswordAutosaveEnabled = false;
            view.NavigationStarting += (s,a) => {
                if (a.Uri.StartsWith(origin, StringComparison.Ordinal)) return;
                a.Cancel = true;
                if (a.IsUserInitiated) OpenLink(a.Uri);
            };
            view.NewWindowRequested += (s,a) => {
                a.Handled = true;
                if (!a.IsUserInitiated) return;
                if (a.Uri.StartsWith(origin, StringComparison.Ordinal)) view.Navigate(a.Uri);
                else OpenLink(a.Uri);
            };
            view.WebMessageReceived += (s,a) => {
                if (a.Source.StartsWith(origin, StringComparison.Ordinal) && a.WebMessageAsJson == "\"nvidia-key\"")
                    BeginInvoke((Action)EditKey);
            };
            view.DocumentTitleChanged += (s,a) => Text = view.DocumentTitle;
            view.NavigationCompleted += (s,a) => {
                if (a.IsSuccess) { loading.Hide(); browser.Show(); browser.Focus(); }
                else if (a.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    loading.Text = "Unable to open ProfessorAI. Close and reopen the app.";
            };
            view.Navigate(origin + "?desktop=" + Application.ProductVersion);
            server.Exited += (s,a) => {
                if (!closing && IsHandleCreated) BeginInvoke((Action)(() => {
                    browser.Hide();
                    loading.Text = "The local tutor stopped. Close and reopen ProfessorAI.";
                    loading.Show();
                }));
            };
            server.EnableRaisingEvents = true;
        }
        catch (Exception ex)
        {
            if (closing) return;
            MessageBox.Show(this, ex.Message + "\n\nStartup log: " + Path.Combine(Data, @"var\server.log"),
                "ProfessorAI startup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    static void OpenLink(string url)
    {
        Uri target;
        if (Uri.TryCreate(url, UriKind.Absolute, out target) && (target.Scheme == "https" || target.Scheme == "http"))
            Process.Start(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true });
    }

    async void EditKey()
    {
        if (GlobalKey()) {
            MessageBox.Show(this, "ProfessorAI is using your Windows environment key. To change it, update the environment variable and reopen ProfessorAI.", "NVIDIA key");
            return;
        }
        using (var dialog = new Form { Text = "NVIDIA key", StartPosition = FormStartPosition.CenterParent,
            BackColor = BackColor, ForeColor = Color.White, ClientSize = new Size(476, 172),
            FormBorderStyle = FormBorderStyle.FixedDialog, Font = new Font("Segoe UI", 10),
            MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = false })
        {
            var hint = new Label { Text = "Paste your NVIDIA API key. Windows encrypts it for your account on this PC.",
                Location = new Point(18,14), Size = new Size(440,48) };
            var key = new TextBox { UseSystemPasswordChar = true, Location = new Point(18,67), Width = 440, MaxLength = 512 };
            var save = new Button { Text = "Save key", DialogResult = DialogResult.OK, Location = new Point(344,115),
                Size = new Size(114,36), BackColor = Color.FromArgb(94,72,182), FlatStyle = FlatStyle.Flat, Enabled = false };
            var forget = new Button { Text = "Remove saved key", DialogResult = DialogResult.No, Location = new Point(18,115),
                Size = new Size(164,36), FlatStyle = FlatStyle.Flat, Visible = File.Exists(KeyFile) };
            key.TextChanged += (s,a) => save.Enabled = System.Text.RegularExpressions.Regex.IsMatch(key.Text, @"^[!-~]+$");
            dialog.Controls.AddRange(new Control[]{hint,key,save,forget});
            dialog.AcceptButton = save;
            var choice = dialog.ShowDialog(this);
            if (choice != DialogResult.OK && choice != DialogResult.No) return;
            try {
                string value = choice == DialogResult.OK ? key.Text : "";
                if (value.Length == 0) File.Delete(KeyFile);
                else File.WriteAllBytes(KeyFile, ProtectedData.Protect(Encoding.UTF8.GetBytes(value), null, DataProtectionScope.CurrentUser));
                server.StandardInput.WriteLine("key=" + value);
                if (await server.StandardOutput.ReadLineAsync() == "key-updated" && !closing) browser.Reload();
            } catch (Exception ex) { MessageBox.Show(this, ex.Message, "NVIDIA key"); }
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        closing = true;
        if (started && !server.HasExited)
        {
            server.StandardInput.Close();
            if (!server.WaitForExit(8000) && !server.HasExited) server.Kill();
        }
        server.Dispose();
        base.OnFormClosing(e);
    }
}
