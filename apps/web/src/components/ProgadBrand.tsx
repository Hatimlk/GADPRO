type ProgadBrandProps = {
  tone?: "light" | "dark";
  variant?: "full" | "compact";
  className?: string;
};

export function ProgadBrand({ tone = "light", variant = "full", className = "" }: ProgadBrandProps) {
  const source = variant === "compact"
    ? tone === "dark" ? "/Asset%2011@4x.png" : "/Asset%208@4x.png"
    : tone === "dark" ? "/Asset%2010@4x.png" : "/Asset%206@4x.png";

  return <img src={source} alt="PROGAD — ERP interne de GADIMAT" className={`h-auto object-contain ${className}`} />;
}
