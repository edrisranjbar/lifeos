<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Edi Life OS</title>
<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#111827;color:#f8fafc}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(circle at 20% 10%,#26314d,#111827 55%)}main{width:min(100%,420px);padding:34px;border:1px solid #334155;border-radius:22px;background:#172033eF;box-shadow:0 24px 80px #0006}h1{margin:0 0 8px;font-size:28px}p{color:#aab7cb;margin:0 0 28px}label{display:block;margin:16px 0 7px;color:#cbd5e1}input{width:100%;border:1px solid #475569;border-radius:11px;background:#0f172a;color:#fff;padding:13px;font-size:16px}button{width:100%;margin-top:24px;border:0;border-radius:11px;padding:13px;background:#8b5cf6;color:#fff;font-weight:700;font-size:16px;cursor:pointer}.error{padding:10px 12px;border-radius:10px;background:#7f1d1d;color:#fecaca;margin-bottom:16px}.brand{color:#a78bfa;font-weight:800;margin-bottom:20px}.text-center{text-align:center;margin:auto;display:block;}
</style>
@if (is_file(dirname(base_path()).'/public_html/assets/vue/login.mjs'))
<script type="module" src="/assets/vue/login.mjs"></script>
@endif
</head>
<body>
<main id="lifeos-login">
    <h1 class="text-center">Welcome</h1>
    @if ($error)<div class="error" role="alert">{{ $error }}</div>@endif
    <form method="post" action="/login.php">
        @csrf
        <input type="hidden" name="redirect" value="{{ $redirect }}">
        <label for="username">Username</label>
        <input id="username" name="username" autocomplete="username" required autofocus>
        <label for="password">Password</label>
        <input id="password" type="password" name="password" autocomplete="current-password" required>
        <button type="submit">Sign in</button>
    </form>
</main>
</body>
</html>
