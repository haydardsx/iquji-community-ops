import "./settings-page-title.css";
import "./settings-reference.css";

interface SettingsPageTitleProps {
  root: string;
  group: string;
  page: string;
  title: string;
}

export function SettingsPageTitle({ root, group, page, title }: SettingsPageTitleProps) {
  return (
    <>
      <span aria-hidden="true" className="ops-settings-breadcrumb">
        {root}
        <span>/</span>
        {group}
        <span>/</span>
        {page}
      </span>
      {title}
    </>
  );
}
