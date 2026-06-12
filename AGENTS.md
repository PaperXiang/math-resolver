<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes - APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:geomind-project-rules -->
# GeoMind Project Rules

- This is GeoMind, a Next.js + TypeScript + Tailwind MVP for a high-school solid geometry AI agent.
- Before modifying UI components, read DESIGN.md.
- Keep UI modern, readable, and suitable for an educational tool.
- Do not expose DASHSCOPE_API_KEY to the frontend.
- Only NEXT_PUBLIC_DESMOS_API_KEY may be used in client components.
- Do not add database, login, history, or multi-turn chat.
- Bailian workflow calls are single-turn. Do not pass session_id.
- Keep the workflow result structure compatible with WorkflowResult.
- Use TypeScript and avoid any unless absolutely necessary.
- Useful commands:
  - npm run dev
  - npm run build
  - npm run lint
<!-- END:geomind-project-rules -->
