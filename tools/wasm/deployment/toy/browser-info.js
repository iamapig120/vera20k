(() => {
    const panel = document.querySelector("#browser-info");
    const report = panel.querySelector("textarea");
    const copy = panel.querySelector("button");
    const status = panel.querySelector("[role=status]");
    const ua = navigator.userAgent;
    const hints = navigator.userAgentData;

    function render(details = {}) {
        // A compatibility token (e.g. Chrome in Edge) must not win over the actual brand.
        const tokens = [
            ["Edge", /Edg(?:A|iOS)?\/([\d.]+)/, "Microsoft Edge"],
            ["Opera", /(?:OPR|OPiOS)\/([\d.]+)/, "Opera"],
            ["Samsung Internet", /SamsungBrowser\/([\d.]+)/, "Samsung Internet"],
            ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/, "Firefox"],
            ["Android WebView", /; wv\).*Chrome\/([\d.]+)/, "Android WebView"],
            ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/, "Google Chrome"],
            ["Safari", /Version\/([\d.]+).*Safari\//, "Safari"],
        ];
        const match = tokens.find(([, pattern]) => pattern.test(ua));
        const full = details.fullVersionList || [];
        const low = hints?.brands || [];
        const fullVersion = full.find(({brand}) => brand === match?.[2])?.version;
        const major = low.find(({brand}) => brand === match?.[2])?.version;
        // Reduced Chromium UA strings contain placeholders such as 150.0.0.0.
        const reported = match && ua.match(match[1])[1];
        const reduced = reported && /\.0\.0\.0$/.test(reported);
        const version = fullVersion || (reduced ? major || reported.split(".")[0] : reported);
        const platform = hints?.platform || (
            /Android/.test(ua) ? "Android" :
            /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
                ? "iOS / iPadOS" :
            /Windows/.test(ua) ? "Windows" : /Macintosh/.test(ua) ? "macOS" :
            /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : navigator.platform
        );
        report.value = [
            `浏览器: ${match ? `${match[0]} ${version}` : "无法识别"}`,
            `平台: ${platform || "未报告"}${details.platformVersion ? ` (${details.platformVersion})` : ""}`,
            `运行方式: ${window === window.top ? "独立页面" : "嵌入页面"}`,
            `WebGPU 接口: ${navigator.gpu ? "有" : "无"}`,
            `UA: ${ua || "未报告"}`,
        ].join("\n");
    }

    let loaded = false;
    panel.addEventListener("toggle", async () => {
        if (!panel.open || loaded) return;
        loaded = true;
        render();
        try {
            const details = await hints?.getHighEntropyValues?.(["fullVersionList", "platformVersion"]);
            if (details) render(details);
        } catch {
            // Embedded pages can deny access; the UA report remains available.
        }
    });
    copy.addEventListener("click", async () => {
        if (!report.value) render();
        status.textContent = "";
        try {
            await navigator.clipboard.writeText(report.value);
            status.textContent = "已复制";
        } catch {
            report.focus();
            report.select();
            status.textContent = "自动复制不可用，请手动复制已选中的文字。";
        }
    });
})();
