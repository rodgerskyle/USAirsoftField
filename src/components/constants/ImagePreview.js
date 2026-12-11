import React from 'react';
import PropTypes from 'prop-types';

import '../../App.css';
import './ImagePreview.css';
import HighlightOffIcon from '@mui/icons-material/HighlightOff';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';

import MUIButton from '@mui/material/Button';
import { Form } from 'react-bootstrap';

import { Typeahead } from 'react-bootstrap-typeahead';
import 'react-bootstrap-typeahead/css/Typeahead.css';


export const ImagePreview = ({ dataUri, handleRetakePhoto, handleAcceptPhoto, setGroup, setFullname, fullname, groups, selectedGroup, uploading, sources, refresh }) => {
  const names = { bookings: 'Party Calendar', rentals: 'Open rentals', checkIns: 'Check-in groups' };
  const missing = Object.keys(sources).filter(key => sources[key] === 'unavailable').map(key => names[key]);
  const loading = Object.values(sources).includes('loading');
  const selected = selectedGroup[0];

  return (
    <section className="scan-waiver-review" aria-labelledby="scan-waiver-review-title">
      <header className="scan-waiver-review-header">
        <div>
          <h3 id="scan-waiver-review-title">Review scanned waiver</h3>
          <p>Make sure the entire waiver is readable, then enter the customer's name.</p>
        </div>
      </header>

      <div className="scan-waiver-preview-frame">
        <img className="scan-waiver-preview-image" src={dataUri} alt="Scanned waiver preview" />
      </div>

      <Form id="scan-waiver-details-form" className="scan-waiver-form" onSubmit={(event) => {
        event.preventDefault();
        const search = event.currentTarget.elements.namedItem('scanParty')?.value.trim();
        handleAcceptPhoto(Boolean(search && !selected));
      }}>
        <Form.Group controlId="scan-waiver-fullname">
          <Form.Label>Customer full name</Form.Label>
          <Form.Control
            name="fullname"
            value={fullname}
            onChange={(e) => {
              setFullname(e.target.value)
            }}
            disabled={uploading}
            type="text"
            autoComplete="off"
            placeholder="First and last name"
          />
        </Form.Group>

        <Form.Group controlId="scan-waiver-group">
          <div className="scan-party-label">
            <Form.Label>Party or rental group <span>(optional)</span></Form.Label>
            <button type="button" disabled={uploading} onClick={refresh}>Refresh</button>
          </div>
          <Typeahead
            id="scan-waiver-group-picker"
            inputProps={{ id: 'scan-waiver-group', name: 'scanParty', 'aria-describedby': 'scan-party-help' }}
            onChange={setGroup}
            options={groups}
            selected={selectedGroup}
            clearButton
            maxResults={Number.MAX_SAFE_INTEGER}
            isLoading={loading}
            emptyLabel={loading ? 'Loading parties…' : 'No matching parties or rentals'}
            disabled={uploading}
            placeholder="Search parties or rental groups"
          />
          <small id="scan-party-help">
            {selected?.rental ? 'This will add the player to the open rental.' :
              selected ? 'The party will be saved with this scan. The rental roster stays unchanged.' :
                'Choose an open rental to add a player, or a party to label the scan.'}
          </small>
          {missing.length > 0 && <small role="alert">{missing.join(', ')} unavailable. Refresh to retry or scan without a group.</small>}
        </Form.Group>
      </Form>

      <div className="scan-waiver-actions">
        <MUIButton
          className="scan-waiver-action scan-waiver-retake"
          variant="outlined"
          type="button"
          startIcon={<HighlightOffIcon />}
          disabled={uploading}
          onClick={handleRetakePhoto}
        >
          Retake photo
        </MUIButton>
        <MUIButton
          className="scan-waiver-action scan-waiver-submit"
          variant="contained"
          color="success"
          type="submit"
          form="scan-waiver-details-form"
          startIcon={<CheckCircleOutlineIcon />}
          disabled={uploading}
        >
          {uploading ? 'Saving waiver…' : 'Submit waiver'}
        </MUIButton>
      </div>
    </section>
  );
};

ImagePreview.propTypes = {
  dataUri: PropTypes.string.isRequired,
  handleRetakePhoto: PropTypes.func.isRequired,
  handleAcceptPhoto: PropTypes.func.isRequired,
  setGroup: PropTypes.func.isRequired,
  setFullname: PropTypes.func.isRequired,
  fullname: PropTypes.string.isRequired,
  sources: PropTypes.object.isRequired,
  refresh: PropTypes.func.isRequired,
  groups: PropTypes.arrayOf(PropTypes.object),
  selectedGroup: PropTypes.arrayOf(PropTypes.object),
  uploading: PropTypes.bool,
};

ImagePreview.defaultProps = {
  groups: [],
  selectedGroup: [],
  uploading: false,
};

export default ImagePreview;
