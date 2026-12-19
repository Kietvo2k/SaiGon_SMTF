import { ExternalLink, MapPin, Video } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { threeDFocusHref } from '@/shared/map/links';
import type { JunctionView } from '@/shared/map/types';

export interface JunctionDetailProps {
  junction: JunctionView;
  onSetFrom?: (junctionId: string) => void;
  onSetTo?: (junctionId: string) => void;
  onClose?: () => void;
}

export function JunctionDetail({ junction, onSetFrom, onSetTo, onClose }: JunctionDetailProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{junction.name}</span>
            </CardTitle>
            <CardDescription>{junction.id} · {junction.shortName}</CardDescription>
          </div>
          {onClose && (
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>Đóng</Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="text-xs text-muted-foreground">
          Toạ độ: {junction.lat.toFixed(5)}, {junction.lng.toFixed(5)}
        </div>
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Video className="h-3.5 w-3.5" aria-hidden="true" />
            Camera ({junction.cameras.length})
          </p>
          {junction.cameras.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có camera gắn nút này.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {junction.cameras.map(camera => (
                <li key={camera.id} className="flex gap-2">
                  <span className="shrink-0 font-mono text-xs">{camera.id}</span>
                  <span className="min-w-0 text-muted-foreground">{camera.label}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link to={threeDFocusHref(junction.id)}>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Xem trên 3D
            </Link>
          </Button>
          {onSetFrom && (
            <Button type="button" size="sm" variant="outline" onClick={() => onSetFrom(junction.id)}>
              Đặt điểm đi
            </Button>
          )}
          {onSetTo && (
            <Button type="button" size="sm" variant="outline" onClick={() => onSetTo(junction.id)}>
              Đặt điểm đến
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
