<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Edi Life OS</title>
<style>
:root {
    color-scheme: dark;
    font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
    background: #15161b;
    color: #f6f5ee;
}
* { box-sizing: border-box; }
body {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 22px;
    background: radial-gradient(ellipse at 75% 15%, #253594 0%, #161e43 32%, #15161b 75%);
}
main {
    width: min(100%, 430px);
    padding: clamp(24px, 6vw, 40px);
    border: 1px solid #424b72;
    border-radius: 22px;
    background: #202128;
    box-shadow: 0 24px 80px #08071180;
}
.brand {
    display: flex;
    align-items: center;
    gap: 9px;
    color: #e0e6ff;
    font-weight: 750;
}
.brand svg { width: 31px; height: 31px; }
h1 {
    margin: 22px 0 20px;
    font-size: clamp(28px, 6vw, 36px);
    line-height: 1.15;
    letter-spacing: -.045em;
}
label { display: block; margin: 16px 0 7px; color: #ceced6; font-weight: 600; }
input, button { min-height: 47px; font: inherit; border-radius: 10px; }
input {
    width: 100%;
    border: 1px solid #555967;
    background: #191a20;
    color: #f6f5ee;
    padding: 10px 12px;
    font-size: 16px;
}
:focus-visible { outline: 2px solid #d0d9ff; outline-offset: 3px; }
button {
    width: 100%;
    margin-top: 24px;
    border: 0;
    padding: 10px 14px;
    background: #b8c5ff;
    color: #121b48;
    font-weight: 750;
    cursor: pointer;
}
button:hover { background: #d0d9ff; }
button:disabled { opacity: .7; cursor: wait; }
.error { padding: 10px 12px; border-radius: 10px; background: #4a222d; color: #ffd5dd; }
</style>
@if (is_file(dirname(base_path()).'/public_html/assets/vue/login.mjs'))
<script type="module" src="/assets/vue/login.mjs"></script>
@endif
</head>
<body>
<main aria-labelledby="sign-in-title">
    <div class="brand">
        <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#b8c5ff"/><path d="M9 11h12M9 16h9M9 21h12M9 11v10" stroke="#15161b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="21" r="1.5" fill="#15161b"/></svg>
        <span>Edi Life OS</span>
    </div>
    <h1 id="sign-in-title">Sign in</h1>
    <div id="lifeos-login">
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
    </div>
</main>
</body>
</html>
