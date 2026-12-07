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
            <stop offset="0%" stopColor="#292524" />
            <stop offset="100%" stopColor="#1C1917" />
          </linearGradient>
        </defs>

        <g fill="none">
          {/* The Outer 'A' Frame: Sweeping Arched Shelter */}
          <path
            d="M 132 405 L 228 138 C 238 110 274 110 284 138 L 380 405"
            stroke={`url(#${markGradId})`}
            strokeWidth="38"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Central Sculpted Heart (Crossbar of 'A') */}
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

          {/* Dynamic Listening Pulse / EKG Wave inside the Heart */}
          <path
            d="M 188 285 L 220 285 L 232 255 L 248 318 L 264 268 L 276 285 L 324 285"
            stroke="#FFF0DF"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Listening Crest / Voice Sensor Dot (Rationed Coral Accent) */}
          <circle cx="256" cy="180" r="15" fill="#FF6900" />
        </g>
      </svg>
    );
  }

  const bgId = `airaIconBg-${uid}`;
  const glossId = `airaIconGloss-${uid}`;

  // Variant: "icon" with Cream Island Saturated Violet Squircle + Warm Cream Elements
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
          <stop offset="0%" stopColor="#4830A8" />
          <stop offset="55%" stopColor="#38228A" />
          <stop offset="100%" stopColor="#301860" />
        </linearGradient>
        <radialGradient id={glossId} cx="22%" cy="18%" r="65%">
          <stop offset="0%" stopColor="#EFABFB" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#EFABFB" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Background Rounded Squircle */}
      <rect width="512" height="512" rx="124" fill={`url(#${bgId})`} />
      <rect width="512" height="512" rx="124" fill={`url(#${glossId})`} />

      {/* Logo Mark: Warm Cream (#FFF0DF) Elements */}
      <g fill="none">
        {/* The Outer 'A' Frame: Arched Shelter */}
        <path
          d="M 132 405 L 228 138 C 238 110 274 110 284 138 L 380 405"
          stroke="#FFF0DF"
          strokeWidth="38"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Central Sculpted Heart (Integrated Crossbar) */}
        <path
          d="M 256 242
             C 244 218 214 208 194 226
             C 172 246 174 278 196 304
             L 256 364
             L 316 304
             C 338 278 340 246 318 226
             C 298 208 268 218 256 242 Z"
          fill="#FFF0DF"
          stroke="#FFF0DF"
          strokeWidth="6"
          strokeLinejoin="round"
        />

        {/* EKG Lifeline / Listening Wave inside Heart (Deep Violet) */}
        <path
          d="M 188 285 L 220 285 L 232 255 L 248 318 L 264 268 L 276 285 L 324 285"
          stroke="#301860"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Listening Crest / Voice Sensor Dot (Lilac Accent) */}
        <circle cx="256" cy="180" r="15" fill="#EFABFB" />
      </g>
    </svg>
  );
}
