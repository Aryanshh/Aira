"use client";

import * as React from "react";

export interface AiraLogoProps extends React.SVGProps<SVGSVGElement> {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  variant?: "icon" | "mark";
  animateHeartbeat?: boolean;
}

const sizeMap = {
  xs: 24,
  sm: 32,
  md: 40,
  lg: 64,
  xl: 120,
};

export function AiraLogo({
  size = "md",
  variant = "icon",
  animateHeartbeat = false,
  className = "",
  ...props
}: AiraLogoProps) {
  const dimension = sizeMap[size];
  const uid = React.useId().replace(/:/g, "");

  if (variant === "mark") {
    const markGradId = `airaMarkGrad-${uid}`;
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={dimension}
        height={dimension}
        className={`${animateHeartbeat ? "animate-heartbeat" : ""} ${className}`}
        aria-label="AIRA Care Logo"
        role="img"
        {...props}
      >
        <defs>
          <linearGradient id={markGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#D95338" />
            <stop offset="100%" stopColor="#B5472F" />
          </linearGradient>
        </defs>

        <g fill="none">
          <path
            d="M 132 405 L 228 138 C 238 110 274 110 284 138 L 380 405"
            stroke={`url(#${markGradId})`}
            strokeWidth="38"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <path
            d="M 256 242
               C 244 218 214 208 194 226
               C 172 246 174 278 196 304
               L 256 364
               L 316 304
               C 338 278 340 246 318 226
               C 298 208 268 218 256 242 Z"
            fill={`url(#${markGradId})`}
            stroke={`url(#${markGradId})`}
            strokeWidth="6"
            strokeLinejoin="round"
          />

          <path
            d="M 188 285 L 220 285 L 232 255 L 248 318 L 264 268 L 276 285 L 324 285"
            stroke="#FFFFFF"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <circle cx="256" cy="180" r="15" fill={`url(#${markGradId})`} />
        </g>
      </svg>
    );
  }

  const bgId = `airaIconBg-${uid}`;
  const glossId = `airaIconGloss-${uid}`;

  // Variant: "icon" with Warm Sunset Terracotta Squircle + Pure White Mark + Terracotta Pulse
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={dimension}
      height={dimension}
      className={`${animateHeartbeat ? "animate-heartbeat" : ""} ${className}`}
      aria-label="AIRA Care Icon"
      role="img"
      {...props}
    >
      <defs>
        <linearGradient id={bgId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#D95338" />
          <stop offset="50%" stopColor="#B5472F" />
          <stop offset="100%" stopColor="#8E2D18" />
        </linearGradient>
        <radialGradient id={glossId} cx="22%" cy="18%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.20" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="512" height="512" rx="124" fill={`url(#${bgId})`} />
      <rect width="512" height="512" rx="124" fill={`url(#${glossId})`} />

      <g fill="none">
        <path
          d="M 132 405 L 228 138 C 238 110 274 110 284 138 L 380 405"
          stroke="#FFFFFF"
          strokeWidth="38"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <path
          d="M 256 242
             C 244 218 214 208 194 226
             C 172 246 174 278 196 304
             L 256 364
             L 316 304
             C 338 278 340 246 318 226
             C 298 208 268 218 256 242 Z"
          fill="#FFFFFF"
          stroke="#FFFFFF"
          strokeWidth="6"
          strokeLinejoin="round"
        />

        <path
          d="M 188 285 L 220 285 L 232 255 L 248 318 L 264 268 L 276 285 L 324 285"
          stroke="#B5472F"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <circle cx="256" cy="180" r="15" fill="#FFFFFF" />
      </g>
    </svg>
  );
}
