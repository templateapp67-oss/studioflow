declare module 'cloudflare:workers' {
  export const env: {
    ASSETS: {
      fetch(request: globalThis.Request): Promise<globalThis.Response>;
    };
  };
}

declare module 'cloudflare:node' {
  export function httpServerHandler(options: { port: number }): {
    fetch(request: Request): Promise<Response>;
  };
}

declare module '*.cjs' {
  const value: any;
  export default value;
}
