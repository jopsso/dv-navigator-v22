import { Icon } from './AppUi';

export default function PersonalJourneyCard({ journey, onOpen, className = '', showIcon = true, showDecorativeGlobe = false }) {
  if (!journey) return null;

  const progress = Math.min(100, Math.max(0, Number(journey.progress) || 0));
  const isWinner = journey.type === 'winner';

  return (
    <aside className={`home-focus-card personal-journey-card ${className}`} aria-label="Ваш следующий шаг">
      <div className="home-focus-topline">
        <div>
          <span className="home-focus-overline">ВАШ СЛЕДУЮЩИЙ ШАГ</span>
          <span className="home-focus-stage">{journey.stageLabel}</span>
        </div>
        {showIcon ? (
          <span className="home-focus-icon"><Icon name={journey.icon} size={24}/></span>
        ) : null}
      </div>
      <h2>{journey.title}</h2>
      <p>{journey.description}</p>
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
      <button type="button" className="home-focus-button" onClick={onOpen}>
        {journey.buttonLabel} <Icon name="arrow" size={16}/>
      </button>
      <small className="home-focus-footnote">
        {isWinner
          ? 'Отметки в приложении не заменяют официальные уведомления и решения Госдепартамента.'
          : 'Прогресс — это ваш личный чек-лист, а не подтверждение соответствия официальным требованиям.'}
      </small>
      {showDecorativeGlobe ? (
        <span className="hero-card-art" aria-hidden="true">
          <Icon name="globe" size={160}/>
        </span>
      ) : null}
    </aside>
  );
}
