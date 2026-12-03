import { Icon } from './AppUi';

export default function PersonalJourneyCard({
  journey,
  onOpen,
  className = '',
  showIcon = true,
  showDecorativeGlobe = false,
  compact = false,
  showFootnote = true,
  titleOverride,
  descriptionOverride,
  buttonLabelOverride,
}) {
  if (!journey) return null;

  const progress = Math.min(100, Math.max(0, Number(journey.progress) || 0));
  const isWinner = journey.type === 'winner';
  const total = Math.max(1, Number(journey.total) || 1);
  const completed = Math.max(0, Number(journey.completed) || 0);
  const currentStep = Math.min(total, completed + 1);
  const stageLabel = journey.stageLabel === 'Начало подготовки' ? 'Начало' : journey.stageLabel;
  const compactStepLabel = `Шаг ${currentStep} из ${total} · ${stageLabel || 'Продолжение'}`;

  return (
    <aside className={`home-focus-card personal-journey-card ${className}${compact ? ' home-focus-compact' : ''}`} aria-label="Ваш следующий шаг">
      {compact ? (
        <div className="home-focus-compact-head">
          <span className="home-focus-compact-step">{compactStepLabel}</span>
          <strong className="home-focus-compact-percent">{progress}%</strong>
        </div>
      ) : (
        <div className="home-focus-topline">
          <div>
            <span className="home-focus-overline">ВАШ СЛЕДУЮЩИЙ ШАГ</span>
            <span className="home-focus-stage">{journey.stageLabel}</span>
          </div>
          {showIcon ? (
            <span className="home-focus-icon"><Icon name={journey.icon} size={24}/></span>
          ) : null}
        </div>
      )}
      <h2>{titleOverride || journey.title}</h2>
      <p>{descriptionOverride || journey.description}</p>
      {compact ? (
        <div
          className="home-focus-track"
          role="progressbar"
          aria-label="Прогресс персонального маршрута"
          aria-valuenow={progress}
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <span style={{ width: progress + '%' }}/>
        </div>
      ) : (
        <>
          <div className="home-focus-meta">
            <span>{journey.completed} из {journey.total} действий выполнено</span>
            <strong>{progress}%</strong>
          </div>
          <div
            className="home-focus-track"
            role="progressbar"
            aria-label="Прогресс персонального маршрута"
            aria-valuenow={progress}
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <span style={{ width: progress + '%' }}/>
          </div>
        </>
      )}
      <button type="button" className="home-focus-button" onClick={onOpen}>
        {buttonLabelOverride || journey.buttonLabel}
        {!compact ? <Icon name="arrow" size={16}/> : null}
      </button>
      {showFootnote ? (
        <small className="home-focus-footnote">
          {isWinner
            ? 'Отметки в приложении не заменяют официальные уведомления и решения Госдепартамента.'
            : 'Прогресс — это ваш личный чек-лист, а не подтверждение соответствия официальным требованиям.'}
        </small>
      ) : null}
      {showDecorativeGlobe ? (
        <span className="hero-card-art" aria-hidden="true">
          <Icon name="globe" size={160}/>
        </span>
      ) : null}
    </aside>
  );
}
